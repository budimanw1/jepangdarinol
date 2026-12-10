"""Jepang Dari Nol WSGI application and local preview."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
from hashlib import scrypt, sha256
from hmac import compare_digest
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie
import json
import logging
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
from socketserver import ThreadingMixIn
from threading import BoundedSemaphore
from time import time
from wsgiref.simple_server import WSGIServer, make_server

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
DATABASE = Path(os.environ.get("JDN_DATABASE", ROOT / "data/jdn.sqlite3")).resolve()
ORIGIN = os.environ.get("JDN_ORIGIN", "http://localhost:3000").rstrip("/")
SECURE = ORIGIN.startswith("https://")
COOKIE = "__Host-jdn_session" if SECURE else "jdn_session"
SESSION_SECONDS = 7 * 86400
LESSONS = {lesson["id"]: lesson for lesson in json.loads((ROOT / "curriculum.json").read_text())}
PLANS = {"plus": "Plus", "pro": "Pro", "premium": "Premium", "intensif": "Intensif"}
DUMMY_SALT = bytes(16)
PASSWORD_SLOTS = BoundedSemaphore(3)
STATIC = {"/": "index.html", "/dashboard": "dashboard.html", "/akun": "dashboard.html"}
STATIC.update({
    "/" + file.name: file.name for file in PUBLIC.iterdir()
    if file.is_file() and file.suffix in {".css", ".js", ".webmanifest", ".webp", ".png"}
})
HEADERS = [
    ("Content-Security-Policy", "default-src 'self'; style-src 'self'; img-src 'self'; "
     "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
    ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
    ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
]
if SECURE:
    HEADERS.append(("Strict-Transport-Security", "max-age=31536000"))


class RequestError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def connect():
    db = sqlite3.connect(DATABASE, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize():
    DATABASE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with closing(connect()) as db, db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
          salt BLOB NOT NULL, password BLOB NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
          digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          expires INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
        CREATE TABLE IF NOT EXISTS progress (
          user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          lesson_id TEXT NOT NULL, completed_at TEXT NOT NULL, PRIMARY KEY (user_id, lesson_id)
        );
        CREATE TABLE IF NOT EXISTS mail (
          id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          direction TEXT NOT NULL CHECK(direction IN ('in','out')), subject TEXT NOT NULL,
          body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT
        );
        CREATE INDEX IF NOT EXISTS mail_user ON mail(user_id, direction, id DESC);
        CREATE TABLE IF NOT EXISTS rate (
          key TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL,
          PRIMARY KEY (key, bucket)
        );
        CREATE TABLE IF NOT EXISTS plan_interest (
          user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          plan TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, plan)
        );
        """)


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def digest(value):
    return sha256(value.encode()).hexdigest()


def password_hash(password, salt):
    if not PASSWORD_SLOTS.acquire(timeout=2):
        raise RequestError(503, "Layanan akun sedang sibuk. Coba kembali sebentar lagi.")
    try:
        return scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=64 * 1024**2)
    finally:
        PASSWORD_SLOTS.release()


def input_text(data, key, low, high, strip=True):
    value = data.get(key)
    if not isinstance(value, str):
        raise RequestError(400, "Periksa kembali isian formulir.")
    value = value.strip() if strip else value
    if not low <= len(value) <= high or any(0xD800 <= ord(char) <= 0xDFFF for char in value):
        raise RequestError(400, "Periksa kembali panjang isian formulir.")
    return value


def request_data(env):
    if env.get("HTTP_ORIGIN") != ORIGIN:
        raise RequestError(403, "Asal permintaan tidak diizinkan.")
    if env.get("CONTENT_TYPE", "").split(";", 1)[0] != "application/json":
        raise RequestError(415, "Format permintaan harus JSON.")
    length = env.get("CONTENT_LENGTH", "")
    if not length.isdecimal() or not 0 < int(length) <= 8192:
        raise RequestError(400, "Ukuran permintaan tidak valid.")
    try:
        data = json.loads(env["wsgi.input"].read(int(length)))
    except (ValueError, UnicodeError, RecursionError):
        raise RequestError(400, "Format data tidak valid.") from None
    if not isinstance(data, dict):
        raise RequestError(400, "Format data tidak valid.")
    return data


def cookie_token(env):
    try:
        item = SimpleCookie(env.get("HTTP_COOKIE", "")).get(COOKIE)
        if item and re.fullmatch(r"[A-Za-z0-9_-]{43}", item.value):
            return item.value
    except CookieError:
        pass
    return ""


def cookie(value, age):
    return ("Set-Cookie", f"{COOKIE}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax"
            + ("; Secure" if SECURE else ""))


def current_user(db, env):
    token = cookie_token(env)
    if not token:
        return None
    return db.execute("""
      SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.digest=? AND s.expires>?
    """, (digest(token), int(time()))).fetchone()


def rate_limit(db, key, limit, window):
    now = int(time())
    with db:
        count = db.execute("""
          INSERT INTO rate VALUES (?, ?, 1) ON CONFLICT(key,bucket) DO UPDATE SET hits=hits+1
          RETURNING hits
        """, (digest(key), now // window * window)).fetchone()[0]
        db.execute("DELETE FROM rate WHERE bucket < ?", (now - 86400,))
    if count > limit:
        raise RequestError(429, "Terlalu banyak percobaan. Coba lagi nanti.")


def add_mail(db, user_id, direction, subject, body):
    db.execute("INSERT INTO mail(user_id,direction,subject,body,created_at) VALUES (?,?,?,?,?)",
               (user_id, direction, subject, body, timestamp()))


def authenticate(db, env, data, register):
    email = input_text(data, "email", 3, 254).lower()
    password = input_text(data, "password", 12 if register else 1, 128, strip=False)
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise RequestError(400, "Alamat email tidak valid.")
    rate_limit(db, "auth-peer:" + env.get("REMOTE_ADDR", ""), 90, 60)
    rate_limit(db, "auth-email:" + email, 8, 900)
    if register:
        name = input_text(data, "name", 2, 60)
        salt = secrets.token_bytes(16)
        hashed = password_hash(password, salt)
        try:
            with db:
                user_id = db.execute("INSERT INTO users(email,name,salt,password,created_at) VALUES (?,?,?,?,?)",
                                     (email, name, salt, hashed, timestamp())).lastrowid
                add_mail(db, user_id, "in", "Selamat datang di Jepang Dari Nol",
                         "Mulai dari Hiragana di ruang belajar. Progres kuis akan tersimpan di akun ini.")
        except sqlite3.IntegrityError:
            raise RequestError(409, "Pendaftaran tidak dapat diproses. Jika sudah punya akun, silakan masuk.") from None
    else:
        row = db.execute("SELECT id,salt,password FROM users WHERE email=?", (email,)).fetchone()
        hashed = password_hash(password, row["salt"] if row else DUMMY_SALT)
        if not row or not compare_digest(hashed, row["password"]):
            raise RequestError(401, "Email atau kata sandi salah.")
        user_id = row["id"]
    token = secrets.token_urlsafe(32)
    with db:
        db.execute("DELETE FROM sessions WHERE expires<=? OR digest=?",
                   (int(time()), digest(cookie_token(env))))
        if not register and not db.execute(
            "SELECT 1 FROM users WHERE id=? AND password=?", (user_id, hashed)
        ).fetchone():
            raise RequestError(401, "Email atau kata sandi salah.")
        db.execute("INSERT INTO sessions VALUES (?,?,?)", (digest(token), user_id, int(time()) + SESSION_SECONDS))
    return {"ok": True}, [cookie(token, SESSION_SECONDS)]


def api(path, method, env):
    if path == "/api/lessons" and method == "GET":
        return [{k: v for k, v in lesson.items() if k != "answer"} for lesson in LESSONS.values()], []
    data = request_data(env) if method == "POST" else {}
    with closing(connect()) as db:
        if method == "POST" and path in {"/api/register", "/api/login"}:
            return authenticate(db, env, data, path == "/api/register")
        user = current_user(db, env)
        if path == "/api/session" and method == "GET":
            return {"user": dict(user) if user else None}, []
        if path == "/api/quiz" and method == "POST":
            if data.get("account") is True and not user:
                raise RequestError(401, "Sesi berakhir. Masuk ulang untuk menyimpan progres.")
            lesson = LESSONS.get(input_text(data, "lesson", 1, 50))
            answer = input_text(data, "answer", 1, 100)
            if not lesson or answer not in lesson["options"]:
                raise RequestError(400, "Soal atau jawaban tidak valid.")
            correct = answer == lesson["answer"]
            if correct and user:
                with db:
                    db.execute("INSERT OR IGNORE INTO progress VALUES (?,?,?)", (user["id"], lesson["id"], timestamp()))
            return {"correct": correct}, []
        if not user:
            raise RequestError(401, "Masuk untuk melanjutkan.")
        uid = user["id"]
        if path == "/api/dashboard" and method == "GET":
            progress = db.execute("SELECT lesson_id FROM progress WHERE user_id=?", (uid,))
            mail = db.execute("""SELECT id,direction,subject,body,created_at,read_at
                                 FROM mail WHERE user_id=? ORDER BY id DESC LIMIT 50""", (uid,))
            return {"progress": [row[0] for row in progress], "mail": [dict(row) for row in mail]}, []
        if method == "POST":
            if path == "/api/logout":
                with db:
                    db.execute("DELETE FROM sessions WHERE digest=?", (digest(cookie_token(env)),))
                return {"ok": True}, [cookie("", 0)]
            if path == "/api/password":
                current = input_text(data, "current", 1, 128, strip=False)
                new = input_text(data, "new", 12, 128, strip=False)
                rate_limit(db, f"password:{uid}", 5, 900)
                row = db.execute("SELECT salt,password FROM users WHERE id=?", (uid,)).fetchone()
                if not compare_digest(password_hash(current, row["salt"]), row["password"]):
                    raise RequestError(400, "Kata sandi saat ini salah.")
                salt = secrets.token_bytes(16)
                hashed = password_hash(new, salt)
                with db:
                    changed = db.execute("UPDATE users SET salt=?,password=? WHERE id=? AND password=?",
                                         (salt, hashed, uid, row["password"])).rowcount
                    if not changed:
                        raise RequestError(409, "Kata sandi sudah berubah. Masuk kembali.")
                    db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
                    add_mail(db, uid, "in", "Kata sandi diperbarui",
                             "Kata sandi akunmu telah diganti. Semua sesi sebelumnya telah ditutup.")
                return {"ok": True}, [cookie("", 0)]
            if path == "/api/mail/read":
                message_id = data.get("id")
                if type(message_id) is not int or not 0 < message_id < 2**63:
                    raise RequestError(400, "Pesan tidak valid.")
                with db:
                    result = db.execute("""UPDATE mail SET read_at=COALESCE(read_at,?)
                        WHERE id=? AND user_id=? AND direction='in'""", (timestamp(), message_id, uid))
                    if not result.rowcount:
                        raise RequestError(404, "Pesan tidak ditemukan.")
                return {"ok": True}, []
            if path == "/api/mail/send":
                subject = input_text(data, "subject", 3, 100)
                body = input_text(data, "body", 5, 2000)
                rate_limit(db, f"mail:{uid}", 5, 3600)
                with db:
                    add_mail(db, uid, "out", subject, body)
                return {"ok": True}, []
            if path == "/api/interest":
                plan = input_text(data, "plan", 1, 30)
                if plan not in PLANS:
                    raise RequestError(400, "Paket tidak tersedia.")
                with db:
                    added = db.execute("INSERT OR IGNORE INTO plan_interest VALUES (?,?,?)",
                                       (uid, plan, timestamp())).rowcount
                    if added:
                        add_mail(db, uid, "in", "Minat paket " + PLANS[plan] + " dicatat",
                                 "Kami mencatat pilihanmu. Kamu belum dikenakan biaya.")
                return {"ok": True}, []
    raise RequestError(404, "Halaman tidak ditemukan.")


def application(env, start_response):
    path, method = env["PATH_INFO"], env["REQUEST_METHOD"]
    status, extra = 200, []
    cache = "no-store"
    try:
        if path.startswith("/api/") and method in {"GET", "POST"}:
            content_type = "application/json; charset=utf-8"
            data, extra = api(path, method, env)
            body = json.dumps(data, ensure_ascii=False).encode()
        elif path in STATIC and method in {"GET", "HEAD"}:
            file = PUBLIC / STATIC[path]
            content_type = mimetypes.guess_type(file)[0] or "application/octet-stream"
            if file.suffix == ".webmanifest":
                content_type = "application/manifest+json"
            body = file.read_bytes()
            cache = "no-cache"
        else:
            raise RequestError(404, "Halaman tidak ditemukan.")
    except RequestError as error:
        status, content_type = error.status, "application/json; charset=utf-8"
        body = json.dumps({"error": error.message}, ensure_ascii=False).encode()
    except Exception:
        logging.exception("Unhandled application error")
        status, content_type = 500, "application/json; charset=utf-8"
        body = b'{"error":"Layanan sedang mengalami gangguan."}'
    start_response(f"{status} {HTTPStatus(status).phrase}", HEADERS + extra + [
        ("Content-Type", content_type), ("Content-Length", str(len(body))), ("Cache-Control", cache)
    ])
    return [b"" if method == "HEAD" else body]


class PreviewServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    request_queue_size = 64
    slots = BoundedSemaphore(24)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        request.settimeout(15)
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


def manage(args):
    with closing(connect()) as db, db:
        if args.command == "backup":
            target = Path(args.destination)
            with target.open("xb"):
                pass
            os.chmod(target, 0o600)
            with closing(sqlite3.connect(target)) as backup:
                db.backup(backup)
        elif args.command == "support":
            for row in db.execute("""SELECT mail.id, users.email, mail.subject, mail.body, mail.created_at
              FROM mail JOIN users ON users.id=mail.user_id WHERE direction='out' ORDER BY mail.id DESC LIMIT 100"""):
                print(json.dumps(dict(row), ensure_ascii=False))
        elif args.command == "interests":
            for row in db.execute("""SELECT users.email, plan_interest.plan, plan_interest.created_at
              FROM plan_interest JOIN users ON users.id=plan_interest.user_id ORDER BY plan_interest.created_at DESC"""):
                print(json.dumps(dict(row), ensure_ascii=False))
        elif args.command == "reply":
            row = db.execute("SELECT user_id,subject FROM mail WHERE id=? AND direction='out'", (args.id,)).fetchone()
            if not row or not args.message.strip() or len(args.message) > 2000:
                raise SystemExit("Gunakan ID pesan keluar dan balasan maksimal 2.000 karakter.")
            add_mail(db, row["user_id"], "in", "Balasan: " + row["subject"], args.message.strip())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve")
    serve.add_argument("--port", type=int, default=3000)
    serve.add_argument("--bind", default="127.0.0.1")
    sub.add_parser("init")
    sub.add_parser("support")
    sub.add_parser("interests")
    reply = sub.add_parser("reply")
    reply.add_argument("id", type=int)
    reply.add_argument("message")
    backup = sub.add_parser("backup")
    backup.add_argument("destination")
    args = parser.parse_args()
    initialize()
    if args.command == "serve":
        with make_server(args.bind, args.port, application, server_class=PreviewServer) as server:
            server.serve_forever()
    elif args.command != "init":
        manage(args)
