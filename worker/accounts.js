import { changes, equal, fail, hash, hex, json, message, now, peer, rate, readCookie, setCookie, sql, stamp, text, token, unhex } from './common.js';

const SESSION_AGE = 7 * 86400;
const encoder = new TextEncoder();
const dummySalt = '0'.repeat(32);
const dummyHash = '0'.repeat(64);

async function passwordHash(value, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name:'PBKDF2', hash:'SHA-256', salt:unhex(salt), iterations:100000 }, key, 256
  );
  return hex(bits);
}

function emailOf(data) {
  const email = text(data,'email',3,254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Alamat email tidak valid.');
  return email;
}

export async function currentUser(db, request) {
  const raw = readCookie(request);
  if (!raw) return null;
  const digest = await hash(raw);
  return await sql(db, `SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.digest=? AND s.expires>?`,digest,now()).first();
}

export async function authenticate(db, request, data, register) {
  const email = emailOf(data);
  const password = text(data,'password',register ? 12 : 1,128,false);
  await rate(db,'auth-peer:'+peer(request),50,60);
  await rate(db,'auth-email:'+email,8,900);
  const raw = token();
  const digest = await hash(raw);
  const previous = readCookie(request);
  const drop = sql(db,'DELETE FROM sessions WHERE expires<=? OR digest=?',now(),previous ? await hash(previous) : '');
  if (register) {
    const name = text(data,'name',2,60);
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const derived = await passwordHash(password,salt);
    // Use the newly generated salt and hash to scope follow-on statements to this registration.
    const result = await db.batch([
      sql(db,'INSERT INTO users(email,name,salt,password,created_at) VALUES (?,?,?,?,?) ON CONFLICT(email) DO NOTHING',email,name,salt,derived,stamp()),
      sql(db,`INSERT INTO messages(user_id,direction,subject,body,created_at)
        SELECT id,'in','Selamat datang di Jepang Dari Nol','Mulai dari Hiragana di ruang belajar.',?
        FROM users WHERE email=? AND salt=?`,stamp(),email,salt),
      sql(db,'INSERT INTO sessions SELECT ?,id,? FROM users WHERE email=? AND salt=?',digest,now()+SESSION_AGE,email,salt)
    ]);
    if (!changes(result[0])) fail(409,'Pendaftaran tidak dapat diproses. Jika sudah punya akun, silakan masuk.');
    await drop.run();
  } else {
    const row = await sql(db,'SELECT id,salt,password FROM users WHERE email=?',email).first();
    const derived = await passwordHash(password,row?.salt || dummySalt);
    if (!equal(derived,row?.password || dummyHash) || !row) fail(401,'Email atau kata sandi salah.');
    const [, created] = await db.batch([drop, sql(db,
      'INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND password=?',
      digest,now()+SESSION_AGE,row.id,row.password)]);
    if (!changes(created)) fail(401,'Email atau kata sandi salah.');
  }
  return json({ok:true},setCookie(request,raw,SESSION_AGE));
}

export async function logout(db, request) {
  const cookie = readCookie(request);
  if (cookie) await sql(db,'DELETE FROM sessions WHERE digest=?',await hash(cookie)).run();
  return json({ok:true},setCookie(request,'',0));
}

export async function recover(db, request, data) {
  const email = emailOf(data);
  const code = text(data,'code',43,43);
  const password = text(data,'new',12,128,false);
  await rate(db,'recovery-peer:'+peer(request),25,900);
  await rate(db,'recovery-email:'+email,5,900);
  const digest = await hash(code);
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const derived = await passwordHash(password,salt);
  const [updated] = await db.batch([
    sql(db,`UPDATE users SET salt=?,password=? WHERE email=? AND id IN
      (SELECT user_id FROM recovery_codes WHERE digest=?)`,salt,derived,email,digest),
    ...afterPassword(db,email,salt,'Kata sandi dipulihkan','Kode telah digunakan. Semua sesi sebelumnya ditutup.')
  ]);
  if (!changes(updated)) fail(400,'Email atau kode pemulihan tidak valid.');
  return json({ok:true},setCookie(request,'',0));
}

function afterPassword(db,email,salt,subject,description) {
  return [
    sql(db,'DELETE FROM recovery_codes WHERE user_id IN (SELECT id FROM users WHERE email=? AND salt=?)',email,salt),
    sql(db,'DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email=? AND salt=?)',email,salt),
    sql(db,`INSERT INTO messages(user_id,direction,subject,body,created_at)
      SELECT id,'in',?,?,? FROM users WHERE email=? AND salt=?`,subject,description,stamp(),email,salt)
  ];
}

export async function accountPassword(db, request, user, data, rotate) {
  const current = text(data,'current',1,128,false);
  await rate(db,(rotate?'rotate:':'password:')+user.id,5,900);
  const row = await sql(db,'SELECT salt,password FROM users WHERE id=?',user.id).first();
  if (!row || !equal(await passwordHash(current,row.salt),row.password)) fail(400,'Kata sandi saat ini salah.');
  if (rotate) {
    const code = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const saved = await sql(db,`INSERT INTO recovery_codes
      SELECT id,? FROM users WHERE id=? AND password=?
      ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest`,await hash(code),user.id,row.password).run();
    if (!changes(saved)) fail(409,'Kata sandi sudah berubah. Masuk kembali.');
    return json({code});
  }
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const derived = await passwordHash(text(data,'new',12,128,false),salt);
  const [updated] = await db.batch([
    sql(db,'UPDATE users SET salt=?,password=? WHERE id=? AND password=?',salt,derived,user.id,row.password),
    ...afterPassword(db,user.email,salt,'Kata sandi diperbarui','Semua sesi sebelumnya ditutup.')
  ]);
  if (!changes(updated)) fail(409,'Kata sandi sudah berubah. Masuk kembali.');
  return json({ok:true},setCookie(request,'',0));
}

export async function mailAction(db,user,data,read) {
  if (read) {
    if (!Number.isSafeInteger(data.id) || data.id<1) fail(400,'Pesan tidak valid.');
    const result = await sql(db,`UPDATE messages SET read_at=COALESCE(read_at,?)
      WHERE id=? AND user_id=? AND direction='in'`,stamp(),data.id,user.id).run();
    if (!changes(result)) fail(404,'Pesan tidak ditemukan.');
  } else {
    await rate(db,'mail:'+user.id,5,3600);
    await message(db,user.id,'out',text(data,'subject',3,100),text(data,'body',5,2000)).run();
  }
  return json({ok:true});
}
