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
DATABASE_URL = os.environ.get("JDN_DATABASE_URL")
ORIGIN = os.environ.get("JDN_ORIGIN", "http://localhost:3000").rstrip("/")
SECURE = ORIGIN.startswith("https://")
COOKIE = "__Host-jdn_session" if SECURE else "jdn_session"
SESSION_SECONDS = 7 * 86400
LESSONS = {lesson["id"]: lesson for lesson in json.loads((ROOT / "curriculum.json").read_text())}
PLANS = {"plus": "Plus", "pro": "Pro", "premium": "Premium", "intensif": "Intensif"}
DUMMY_SALT = bytes(16)
PASSWORD_SLOTS = BoundedSemaphore(3)
STATIC = {"/": "index.html", "/dashboard": "dashboard.html", "/akun": "dashboard.html", "/auth/login": "dashboard.html"}
STATIC.update({
    "/" + file.name: file.name for file in PUBLIC.iterdir()
    if file.is_file() and file.suffix in {".css", ".js", ".webmanifest", ".webp", ".png", ".mp3"}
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


class PostgresConnection:
    """Keep transaction handling consistent with sqlite3."""
    def __init__(self, url):
        import psycopg
        from psycopg.rows import dict_row
        from psycopg.conninfo import conninfo_to_dict

        params = conninfo_to_dict(url)
        if params.get("sslmode", "verify-full") != "verify-full":
            raise RuntimeError("JDN_DATABASE_URL harus memakai sslmode=verify-full.")
        params.update(sslmode="verify-full", connect_timeout=5)
        self.connection = psycopg.connect(**params, row_factory=dict_row, prepare_threshold=None)
        try:
            self.connection.execute("SET search_path TO jdn, pg_catalog")
            self.connection.commit()
        except Exception:
            self.connection.close()
            raise

    def execute(self, query, args=()):
        return self.connection.execute(query.replace("?", "%s"), args)

    def close(self):
        self.connection.close()

    def __enter__(self):
        return self

    def __exit__(self, error_type, *_):
        if error_type:
            self.connection.rollback()
        else:
            self.connection.commit()


def connect():
    if DATABASE_URL:
        return PostgresConnection(DATABASE_URL)
    db = sqlite3.connect(DATABASE, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize():
    if not DATABASE_URL:
        DATABASE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    schema = """
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
          salt BLOB NOT NULL, password BLOB NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
          digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          expires INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
        CREATE TABLE IF NOT EXISTS recovery_codes (
          user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, digest TEXT NOT NULL,
          PRIMARY KEY (user_id)
        );
        CREATE TABLE IF NOT EXISTS progress (
          user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          lesson_id TEXT NOT NULL, completed_at TEXT NOT NULL, PRIMARY KEY (user_id, lesson_id)
        );
        CREATE TABLE IF NOT EXISTS quiz_attempts (
          user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          lesson_id TEXT NOT NULL, attempt_id TEXT NOT NULL, score INTEGER NOT NULL,
          total INTEGER NOT NULL, created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, lesson_id, attempt_id)
        );
        CREATE INDEX IF NOT EXISTS attempts_user_lesson ON quiz_attempts(user_id, lesson_id);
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
        """
    with closing(connect()) as db, db:
        if DATABASE_URL:
            schema = schema.replace("id INTEGER PRIMARY KEY", "id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY")
            schema = schema.replace("user_id INTEGER", "user_id BIGINT").replace(" BLOB ", " BYTEA ")
            schema = schema.replace("expires INTEGER", "expires BIGINT").replace("bucket INTEGER", "bucket BIGINT")
            db.execute("SELECT pg_advisory_xact_lock(21948073)")
            db.execute("CREATE SCHEMA IF NOT EXISTS jdn")
            for statement in schema.split(";"):
                if statement.strip():
                    db.execute(statement)
        else:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(schema)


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
        """, (digest(key), now // window * window)).fetchone()["hits"]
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
        with db:
            row = db.execute("""
                INSERT INTO users(email,name,salt,password,created_at) VALUES (?,?,?,?,?)
                ON CONFLICT(email) DO NOTHING RETURNING id
            """, (email, name, salt, hashed, timestamp())).fetchone()
            if not row:
                raise RequestError(409, "Pendaftaran tidak dapat diproses. Jika sudah punya akun, silakan masuk.")
            user_id = row["id"]
            add_mail(db, user_id, "in", "Selamat datang di Jepang Dari Nol",
                     "Mulai dari Hiragana di ruang belajar. Progres kuis akan tersimpan di akun ini.")
    else:
        row = db.execute("SELECT id,salt,password FROM users WHERE email=?", (email,)).fetchone()
        hashed = password_hash(password, row["salt"] if row else DUMMY_SALT)
        if not row or not compare_digest(hashed, row["password"]):
            raise RequestError(401, "Email atau kata sandi salah.")
        user_id = row["id"]
    token = secrets.token_urlsafe(32)
    with db:
        if not register:
            valid = db.execute("UPDATE users SET password=password WHERE id=? AND password=?",
                               (user_id, hashed)).rowcount
            if not valid:
                raise RequestError(401, "Email atau kata sandi salah.")
        db.execute("DELETE FROM sessions WHERE expires<=? OR digest=?",
                   (int(time()), digest(cookie_token(env))))
        db.execute("INSERT INTO sessions VALUES (?,?,?)", (digest(token), user_id, int(time()) + SESSION_SECONDS))
    return {"ok": True}, [cookie(token, SESSION_SECONDS)]


def recover_account(db, env, data):
    email = input_text(data, "email", 3, 254).lower()
    code = input_text(data, "code", 43, 43)
    new = input_text(data, "new", 12, 128, strip=False)
    rate_limit(db, "recovery-peer:" + env.get("REMOTE_ADDR", ""), 25, 900)
    rate_limit(db, "recovery-email:" + email, 5, 900)
    invalid = RequestError(400, "Email atau kode pemulihan tidak valid.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", code):
        raise invalid
    row = db.execute("""
        SELECT users.id FROM users JOIN recovery_codes ON recovery_codes.user_id=users.id
        WHERE users.email=? AND recovery_codes.digest=?
    """, (email, digest(code))).fetchone()
    if not row:
        raise invalid
    uid = row["id"]
    salt = secrets.token_bytes(16)
    hashed = password_hash(new, salt)
    with db:
        # Lock the account before consuming the code to coordinate with rotation and password change.
        matched = db.execute("UPDATE users SET salt=?,password=? WHERE id=?", (salt, hashed, uid)).rowcount
        consumed = db.execute("DELETE FROM recovery_codes WHERE user_id=? AND digest=?",
                              (uid, digest(code))).rowcount
        if not matched or not consumed:
            raise invalid
        db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        add_mail(db, uid, "in", "Kata sandi dipulihkan",
                 "Kode pemulihan telah digunakan. Semua sesi akun sebelumnya telah ditutup.")
    return {"ok": True}, [cookie("", 0)]


def public_lessons():
    for lesson in LESSONS.values():
        yield {
            **lesson,
            "questions": [{key: question[key] for key in ("prompt", "options", "audio") if key in question}
                          for question in lesson["questions"]],
        }


def grade_quiz(db, user, data):
    if data.get("account") is True and not user:
        raise RequestError(401, "Sesi berakhir. Masuk ulang untuk menyimpan progres.")
    lesson = LESSONS.get(input_text(data, "lesson", 1, 50))
    answers = data.get("answers")
    if not lesson or not isinstance(answers, list) or len(answers) != len(lesson["questions"]):
        raise RequestError(400, "Jawab semua soal. Muat ulang halaman jika format kuis berubah.")
    results = []
    for question, answer in zip(lesson["questions"], answers):
        if not isinstance(answer, str) or answer not in question["options"]:
            raise RequestError(400, "Soal atau jawaban tidak valid.")
        results.append({"correct": answer == question["answer"], "explanation": question["explanation"]})
    score = sum(result["correct"] for result in results)
    total = len(results)
    passed = score * 100 >= total * 70
    if user:
        attempt_id = input_text(data, "attempt", 36, 36)
        if not re.fullmatch(r"[0-9a-f-]{36}", attempt_id):
            raise RequestError(400, "Kode percobaan tidak valid.")
        uid = user["id"]
        rate_limit(db, f"quiz:{uid}", 30, 60)
        with db:
            inserted = db.execute("INSERT INTO quiz_attempts VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                                  (uid, lesson["id"], attempt_id, score, total, timestamp())).rowcount
            if not inserted:
                previous = db.execute("""SELECT score,total FROM quiz_attempts
                                         WHERE user_id=? AND lesson_id=? AND attempt_id=?""",
                                      (uid, lesson["id"], attempt_id)).fetchone()
                if (previous["score"], previous["total"]) != (score, total):
                    raise RequestError(409, "Percobaan sudah dicatat. Buka ulang materi untuk mencoba lagi.")
            if passed:
                db.execute("INSERT INTO progress VALUES (?,?,?) ON CONFLICT DO NOTHING", (uid, lesson["id"], timestamp()))
    return {"passed": passed, "score": score, "total": total, "results": results}


def api(path, method, env):
    if path == "/api/lessons" and method == "GET":
        return list(public_lessons()), []
    data = request_data(env) if method == "POST" else {}
    with closing(connect()) as db:
        if method == "POST" and path in {"/api/register", "/api/login"}:
            return authenticate(db, env, data, path == "/api/register")
        if method == "POST" and path == "/api/recovery/reset":
            return recover_account(db, env, data)
        user = current_user(db, env)
        if path == "/api/session" and method == "GET":
            return {"user": dict(user) if user else None}, []
        if path == "/api/quiz" and method == "POST":
            return grade_quiz(db, user, data), []
        if not user:
            raise RequestError(401, "Masuk untuk melanjutkan.")
        uid = user["id"]
        if path == "/api/dashboard" and method == "GET":
            progress = db.execute("SELECT lesson_id FROM progress WHERE user_id=?", (uid,))
            mail = db.execute("""SELECT id,direction,subject,body,created_at,read_at
                                 FROM mail WHERE user_id=? ORDER BY id DESC LIMIT 50""", (uid,))
            best = db.execute("""SELECT lesson_id, MAX(100 * score / total) AS percent
                                 FROM quiz_attempts WHERE user_id=? GROUP BY lesson_id""", (uid,))
            return {"progress": [row["lesson_id"] for row in progress], "mail": [dict(row) for row in mail],
                    "best": {row["lesson_id"]: row["percent"] for row in best}}, []
        if method == "POST":
            if path == "/api/logout":
                with db:
                    db.execute("DELETE FROM sessions WHERE digest=?", (digest(cookie_token(env)),))
                return {"ok": True}, [cookie("", 0)]
            if path == "/api/recovery/rotate":
                password = input_text(data, "current", 1, 128, strip=False)
                rate_limit(db, f"recovery-rotate:{uid}", 5, 900)
                row = db.execute("SELECT salt,password FROM users WHERE id=?", (uid,)).fetchone()
                if not compare_digest(password_hash(password, row["salt"]), row["password"]):
                    raise RequestError(400, "Kata sandi saat ini salah.")
                code = secrets.token_urlsafe(32)
                with db:
                    valid = db.execute("UPDATE users SET password=password WHERE id=? AND password=?",
                                       (uid, row["password"])).rowcount
                    if not valid:
                        raise RequestError(409, "Kata sandi sudah berubah. Masuk kembali.")
                    db.execute("""INSERT INTO recovery_codes VALUES (?,?)
                                  ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest""",
                               (uid, digest(code)))
                return {"code": code}, []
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
                    db.execute("DELETE FROM recovery_codes WHERE user_id=?", (uid,))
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
                    added = db.execute("INSERT INTO plan_interest VALUES (?,?,?) ON CONFLICT DO NOTHING",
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
            if DATABASE_URL:
                raise SystemExit("Untuk PostgreSQL gunakan pg_dump atau cadangan Supabase.")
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
