import { body, changes, equal, fail, hash, hmac, json, message, now, peer, rate, readCookie, setCookie, sql, text, token } from './common.js';

export const plans = Object.freeze({
  plus: { name:'Plus', price:17900 }, pro: { name:'Pro', price:27900 },
  premium: { name:'Premium', price:47900 }, intensif: { name:'Intensif', price:199000 }
});
const ADMIN_AGE = 4 * 3600;
const MAX_EVIDENCE = 512 * 1024;
const FIELDS = 'order_id,plan,provider,amount,status,created_at,expires_at,submitted_at,verified_at';
const safeOrder = /^JDN-[A-F0-9]{24}$/;

export function activeSubscription(db, uid) {
  return sql(db,`SELECT plan,starts_at,expires_at FROM subscriptions
    WHERE user_id=? AND starts_at<=? AND expires_at>? ORDER BY expires_at DESC LIMIT 1`,
    uid,now(),now()).first();
}

function validAdmin(env) {
  return typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length >= 16 && env.ADMIN_PASSWORD.length <= 256;
}

async function adminSession(env, request) {
  const raw = readCookie(request,'jdn_admin');
  if (!validAdmin(env) || !raw) return false;
  return Boolean(await sql(env.DB,'SELECT 1 FROM admin_sessions WHERE digest=? AND expires>?',
    await hmac(env.ADMIN_PASSWORD,raw),now()).first());
}

async function expireOrders(db) {
  await sql(db,"UPDATE payments SET status='expired' WHERE status='created' AND expires_at<=?",now()).run();
}

async function qrisReady(env, request) {
  const result = await env.ASSETS.fetch(new Request(new URL('/qris.png', request.url),{method:'HEAD'}));
  return result.ok && result.headers.get('Content-Type')?.startsWith('image/png');
}

async function orderList(db, uid) {
  await expireOrders(db);
  return (await sql(db,`SELECT ${FIELDS} FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 30`,uid).all()).results;
}

function evidenceOf(value) {
  if (value == null || value === '') return [null,null];
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_EVIDENCE/3)*4) fail(413,'Batas bukti foto 512 KB.');
  let bytes;
  try { bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0)); }
  catch { fail(400,'Bukti pembayaran tidak valid.'); }
  if (bytes.length > MAX_EVIDENCE) fail(413,'Batas bukti foto 512 KB.');
  const png = [137,80,78,71,13,10,26,10].every((byte,i)=>bytes[i]===byte);
  const jpeg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  if (!png && !jpeg) fail(400,'Unggah bukti dalam format JPG atau PNG.');
  return [bytes.buffer,png?'image/png':'image/jpeg'];
}

async function createOrder(env, request, user, data) {
  const db = env.DB;
  const plan = text(data,'plan',1,20);
  if (!Object.hasOwn(plans,plan)) fail(400,'Paket tidak tersedia.');
  if (!await qrisReady(env,request)) fail(503,'Pembayaran belum dibuka. QRIS toko belum tersedia.');
  await rate(db,'order:'+user.id,12,3600);
  await expireOrders(db);
  for (let i=0;i<12;i++) {
    const existing = await sql(db,`SELECT ${FIELDS} FROM payments
      WHERE user_id=? AND plan=? AND provider='qris' AND status IN ('created','pending')`,user.id,plan).first();
    if (existing) return json({order:existing});
    const orderId = 'JDN-' + token().slice(0,24).toUpperCase();
    const fee = 100 + crypto.getRandomValues(new Uint16Array(1))[0] % 900;
    const created = now();
    const order = await sql(db,`INSERT INTO payments(order_id,user_id,plan,provider,amount,created_at,expires_at)
      VALUES (?,?,?,'qris',?,?,?) ON CONFLICT DO NOTHING RETURNING ${FIELDS}`,
      orderId,user.id,plan,plans[plan].price+fee,created,created+86400).first();
    if (order) return json({order}, {}, 201);
  }
  fail(503,'Nominal unik belum tersedia. Coba kembali nanti.');
}

async function submitPayment(db,user,data) {
  const orderId = text(data,'order',28,28);
  if (!safeOrder.test(orderId)) fail(404,'Pesanan tidak ditemukan.');
  const sender = data.sender ? text(data,'sender',2,120) : null;
  const [evidence,type] = evidenceOf(data.evidence);
  if (!sender && !evidence) fail(400,'Isi nama pengirim atau unggah bukti pembayaran.');
  await rate(db,'payment-submit:'+user.id,12,3600);
  const timestamp = now();
  const result = await sql(db,`UPDATE payments SET sender=?,evidence=?,evidence_type=?,submitted_at=?,status='pending'
    WHERE order_id=? AND user_id=? AND provider='qris' AND status='created' AND expires_at>?`,
    sender,evidence,type,timestamp,orderId,user.id,timestamp).run();
  if (!changes(result)) {
    const order = await sql(db,'SELECT status FROM payments WHERE order_id=? AND user_id=?',orderId,user.id).first();
    if (!order) fail(404,'Pesanan tidak ditemukan.');
    if (order.status !== 'pending') fail(409,'Pesanan tidak dapat dikirim. Cek status atau hubungi tim jika sudah membayar.');
  }
  return json({ok:true});
}

export async function billing(env,request,path,data,user) {
  if (!user) fail(401,'Masuk untuk melanjutkan.');
  if (path === '/api/payments' && request.method === 'GET') {
    const [orders,subscription,qris] = await Promise.all([
      orderList(env.DB,user.id),activeSubscription(env.DB,user.id),qrisReady(env,request)
    ]);
    return json({orders,subscription,qris});
  }
  if (path === '/api/payments/create' && request.method === 'POST') return createOrder(env,request,user,data);
  if (path === '/api/payments/submit' && request.method === 'POST') return submitPayment(env.DB,user,data);
  fail(404,'Halaman tidak ditemukan.');
}

export async function admin(env,request,path,data) {
  const db = env.DB;
  const method = request.method;
  if (path === '/api/admin/session' && method === 'GET') {
    return json({configured:validAdmin(env),authenticated:await adminSession(env,request)});
  }
  if (!validAdmin(env)) fail(503,'Admin belum dikonfigurasi.');
  if (path === '/api/admin/login' && method === 'POST') {
    await rate(db,'admin-login:'+peer(request),6,900);
    const password = text(data,'password',1,256,false);
    if (!equal(await hash(password),await hash(env.ADMIN_PASSWORD))) fail(401,'Kata sandi admin salah.');
    const raw = token();
    const previous = readCookie(request,'jdn_admin');
    await db.batch([
      sql(db,'DELETE FROM admin_sessions WHERE expires<=? OR digest=?',now(),previous ? await hmac(env.ADMIN_PASSWORD,previous) : ''),
      sql(db,'INSERT INTO admin_sessions VALUES (?,?)',await hmac(env.ADMIN_PASSWORD,raw),now()+ADMIN_AGE)
    ]);
    return json({ok:true},setCookie(request,raw,ADMIN_AGE,'jdn_admin'));
  }
  if (!await adminSession(env,request)) fail(401,'Masuk sebagai admin.');
  if (path === '/api/admin/logout' && method === 'POST') {
    await sql(db,'DELETE FROM admin_sessions WHERE digest=?',await hmac(env.ADMIN_PASSWORD,readCookie(request,'jdn_admin'))).run();
    return json({ok:true},setCookie(request,'',0,'jdn_admin'));
  }
  if (path === '/api/admin/payments' && method === 'GET') {
    const result = await sql(db,`SELECT p.order_id,p.plan,p.provider,p.amount,p.status,p.sender,p.submitted_at,
      p.verified_at,p.evidence IS NOT NULL AS has_evidence,u.email
      FROM payments p JOIN users u ON u.id=p.user_id
      WHERE p.status IN ('pending','approved','rejected')
      ORDER BY (p.status='pending') DESC,p.submitted_at DESC LIMIT 100`).all();
    return json({orders:result.results});
  }
  if (path === '/api/admin/interests' && method === 'GET') {
    const result = await sql(db,`SELECT i.plan,i.created_at,u.email FROM plan_interest i
      JOIN users u ON u.id=i.user_id ORDER BY i.created_at DESC LIMIT 100`).all();
    return json({interests:result.results});
  }
  if (path === '/api/admin/messages' && method === 'GET') {
    const result = await sql(db,`SELECT m.id,u.email,m.subject,m.body,m.created_at FROM messages m
      JOIN users u ON u.id=m.user_id WHERE m.direction='out' ORDER BY m.id DESC LIMIT 50`).all();
    return json({messages:result.results});
  }
  if (path === '/api/admin/reply' && method === 'POST') {
    if (!Number.isSafeInteger(data.id) || data.id<1) fail(400,'Pesan tidak valid.');
    const row = await sql(db,"SELECT user_id,subject FROM messages WHERE id=? AND direction='out'",data.id).first();
    if (!row) fail(404,'Pesan tidak ditemukan.');
    await message(db,row.user_id,'in','Balasan: '+row.subject,text(data,'body',3,2000)).run();
    return json({ok:true});
  }
  const orderId = path.split('/').at(-1);
  if (path.startsWith('/api/admin/evidence/') && method === 'GET' && safeOrder.test(orderId)) {
    const row = await sql(db,'SELECT evidence,evidence_type FROM payments WHERE order_id=? AND evidence IS NOT NULL',orderId).first();
    if (!row) fail(404,'Bukti pembayaran tidak ditemukan.');
    return new Response(Uint8Array.from(row.evidence),{headers:{
      'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${orderId}-bukti.${row.evidence_type==='image/png'?'png':'jpg'}"`,
      'Cache-Control':'no-store'
    }});
  }
  if (path === '/api/admin/activate' && method === 'POST') {
    const id = text(data,'order',28,28);
    if (!safeOrder.test(id) || data.confirmed !== true) fail(400,'Cocokkan nominal dengan mutasi sebelum aktivasi.');
    const result = await sql(db,`UPDATE payments SET status='approved',verified_at=?
      WHERE order_id=? AND provider='qris' AND status='pending'`,now(),id).run();
    if (!changes(result)) {
      const row = await sql(db,"SELECT status FROM payments WHERE order_id=? AND provider='qris'",id).first();
      if (row?.status !== 'approved') fail(409,'Pesanan masih harus menunggu verifikasi.');
    }
    return json({ok:true});
  }
  if (path === '/api/admin/reject' && method === 'POST') {
    const id = text(data,'order',28,28);
    const result = await sql(db,`UPDATE payments SET status='rejected',verified_at=?
      WHERE order_id=? AND provider='qris' AND status='pending'`,now(),id).run();
    if (!changes(result)) fail(409,'Pesanan tidak dapat ditolak.');
    return json({ok:true});
  }
  fail(404,'Halaman tidak ditemukan.');
}

export async function webhook(env,request,provider) {
  const secret = provider === 'midtrans' ? env.MIDTRANS_SERVER_KEY : env.TRIPAY_PRIVATE_KEY;
  if (!secret) fail(404,'Webhook belum aktif.');
  const {data,raw} = await body(request,16384);
  let order, amount, reference, paid;
  if (provider === 'midtrans') {
    const fields = [data.order_id,data.status_code,data.gross_amount,data.signature_key];
    if (!fields.every(field=>typeof field==='string')) fail(400,'Payload tidak valid.');
    const [id,status,gross,signature] = fields;
    if (!equal(await hash(id+status+gross+secret,'SHA-512'),signature.toLowerCase())) fail(403,'Signature tidak valid.');
    order = id;
    amount = /^\d+(\.0{1,2})?$/.test(gross) ? Number(gross) : null;
    reference = data.transaction_id;
    paid = status==='200' && (data.transaction_status==='settlement' ||
      (data.transaction_status==='capture' && data.fraud_status==='accept'));
    if (paid) {
      // Midtrans signs identity and amount, so confirm the actual settlement state with its API.
      const host = env.MIDTRANS_MODE === 'production' ? 'api.midtrans.com' : 'api.sandbox.midtrans.com';
      const response = await fetch(`https://${host}/v2/${encodeURIComponent(id)}/status`,{
        headers:{Authorization:'Basic '+btoa(secret+':')},signal:AbortSignal.timeout(5000)
      });
      if (!response.ok) fail(502,'Status Midtrans belum dapat diperiksa.');
      const remote = await response.json();
      paid = remote.order_id===id && Number(remote.gross_amount)===amount && remote.transaction_id===reference &&
        (remote.transaction_status==='settlement' || (remote.transaction_status==='capture' && remote.fraud_status==='accept'));
      if (!paid) fail(409,'Status atau nominal Midtrans tidak cocok.');
    }
  } else {
    const signature = request.headers.get('X-Callback-Signature') || '';
    if (!equal(await hmac(secret,raw),signature.toLowerCase())) fail(403,'Signature tidak valid.');
    if (request.headers.get('X-Callback-Event') !== 'payment_status' || data.is_closed_payment !== 1) fail(400,'Jenis callback tidak didukung.');
    order = data.merchant_ref;
    amount = Number(data.total_amount);
    reference = data.reference;
    paid = data.status==='PAID';
  }
  if (!paid) return json({success:true});
  if (typeof order!=='string' || !safeOrder.test(order) || typeof reference!=='string' || !reference ||
      reference.length>128 || !Number.isSafeInteger(amount) || amount<=0) fail(400,'Data pembayaran tidak valid.');
  const stored = await sql(env.DB,'SELECT status,amount,provider_ref FROM payments WHERE order_id=? AND provider=?',order,provider).first();
  if (!stored || stored.amount!==amount || (stored.provider_ref && stored.provider_ref!==reference)) fail(409,'Pesanan atau nominal tidak cocok.');
  if (stored.status==='approved') return json({success:true});
  const result = await sql(env.DB,`UPDATE payments SET status='approved',provider_ref=?,verified_at=?
    WHERE order_id=? AND provider=? AND amount=? AND status IN ('created','pending')
      AND (provider_ref IS NULL OR provider_ref=?)`,reference,now(),order,provider,amount,reference).run();
  if (!changes(result)) {
    const row = await sql(env.DB,'SELECT status,provider_ref FROM payments WHERE order_id=? AND provider=?',order,provider).first();
    if (row?.status!=='approved' || row.provider_ref!==reference) fail(409,'Pesanan tidak dapat diaktifkan.');
  }
  return json({success:true});
}
