const encoder = new TextEncoder();
export const now = () => Math.floor(Date.now() / 1000);
export const stamp = () => new Date().toISOString();
export const sql = (db, statement, ...values) => db.prepare(statement).bind(...values);
export const changes = result => result.meta.changes;
export const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
export const unhex = value => Uint8Array.from(value.match(/../g) || [], pair => parseInt(pair, 16));
export const hash = async (value, algorithm = 'SHA-256') => hex(await crypto.subtle.digest(algorithm, encoder.encode(value)));
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function fail(status, message) { throw new HttpError(status, message); }

export function json(data, headers = {}, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export async function body(request, limit = 8192) {
  if (request.headers.get('Content-Type')?.split(';')[0].toLowerCase() !== 'application/json') {
    fail(415, 'Format permintaan harus JSON.');
  }
  if (!request.body) fail(400, 'Permintaan kosong.');
  if (Number(request.headers.get('Content-Length')) > limit) fail(413, 'Ukuran permintaan terlalu besar.');
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > limit) {
      await reader.cancel();
      fail(413, 'Ukuran permintaan terlalu besar.');
    }
    bytes.set(value, length);
    length += value.length;
  }
  const raw = new TextDecoder().decode(bytes.subarray(0, length));
  let data;
  try { data = JSON.parse(raw); } catch { fail(400, 'Format data tidak valid.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Format data tidak valid.');
  return { data, raw };
}

export function text(data, key, min, max, trim = true) {
  let value = data[key];
  if (typeof value !== 'string') fail(400, 'Periksa kembali isian formulir.');
  if (trim) value = value.trim();
  if (value.length < min || value.length > max) fail(400, 'Periksa panjang isian formulir.');
  return value;
}

export const peer = request => request.headers.get('CF-Connecting-IP') || 'local';

export async function rate(db, key, max, window) {
  const timestamp = now();
  const bucket = Math.floor(timestamp / window) * window;
  const row = await sql(db, `INSERT INTO rate_limits VALUES (?,?,1)
    ON CONFLICT(key,bucket) DO UPDATE SET hits=hits+1 RETURNING hits`, await hash(key), bucket).first();
  if (row.hits > max) fail(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
}

export function cookieName(request, type = 'jdn_session') {
  return new URL(request.url).protocol === 'https:' ? '__Host-' + type : type;
}

export function readCookie(request, type) {
  const key = cookieName(request, type) + '=';
  const entry = (request.headers.get('Cookie') || '').split(';').map(item => item.trim()).find(item => item.startsWith(key));
  const value = entry?.slice(key.length);
  return /^[a-f0-9]{64}$/.test(value || '') ? value : null;
}

export function setCookie(request, value, age, type) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return { 'Set-Cookie': `${cookieName(request,type)}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}` };
}

export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

export const message = (db, uid, direction, subject, content) => sql(db,
  'INSERT INTO messages(user_id,direction,subject,body,created_at) VALUES (?,?,?,?,?)',
  uid, direction, subject, content, stamp());
