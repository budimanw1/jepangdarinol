import curriculum from '../curriculum.json' with { type: 'json' };
import { accountPassword, authenticate, currentUser, logout, mailAction, recover } from './accounts.js';
import { activeSubscription, admin, billing, plans, webhook } from './billing.js';
import { HttpError, body, changes, fail, json, message, now, rate, sql, stamp, text } from './common.js';

const lessons = new Map(curriculum.map(lesson=>[lesson.id,lesson]));
const pages = {
  '/':'/index.html', '/dashboard':'/dashboard.html', '/akun':'/dashboard.html',
  '/auth/login':'/dashboard.html', '/bayar':'/bayar.html', '/admin':'/admin.html',
  '/privasi':'/privasi.html', '/syarat':'/syarat.html', '/kontak':'/kontak.html'
};
const privatePages = new Set(['/dashboard.html','/bayar.html','/admin.html']);

function publicLesson(lesson, includePremium=false) {
  if (lesson.premium && !includePremium) {
    const {id,stage,skill,icon,title,description,premium} = lesson;
    return {id,stage,skill,icon,title,description,premium};
  }
  return {...lesson,questions:lesson.questions.map(({prompt,options,audio})=>
    audio ? {prompt,options,audio} : {prompt,options})};
}

async function quiz(db,user,data) {
  if (data.account===true && !user) fail(401,'Sesi berakhir. Masuk ulang untuk menyimpan progres.');
  const lesson = lessons.get(text(data,'lesson',1,50));
  if (!lesson) fail(400,'Materi tidak tersedia.');
  if (lesson.premium && (!user || !await activeSubscription(db,user.id))) fail(403,'Paket aktif diperlukan untuk materi ini.');
  if (!Array.isArray(data.answers) || data.answers.length!==lesson.questions.length) fail(400,'Jawab semua soal.');
  const results = lesson.questions.map((question,index)=>{
    if (!question.options.includes(data.answers[index])) fail(400,'Soal atau jawaban tidak valid.');
    return {correct:question.answer===data.answers[index],explanation:question.explanation};
  });
  const score = results.filter(result=>result.correct).length;
  const total = results.length;
  const passed = score*100>=total*70;
  if (user) {
    const attempt = text(data,'attempt',36,36);
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(attempt)) fail(400,'Kode percobaan tidak valid.');
    await rate(db,'quiz:'+user.id,30,60);
    const queries = [sql(db,`INSERT INTO quiz_attempts VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      user.id,lesson.id,attempt,score,total,stamp())];
    if (passed) queries.push(sql(db,`INSERT INTO progress SELECT user_id,lesson_id,? FROM quiz_attempts
      WHERE user_id=? AND lesson_id=? AND attempt_id=? AND score=? AND total=? ON CONFLICT DO NOTHING`,
      stamp(),user.id,lesson.id,attempt,score,total));
    const [record] = await db.batch(queries);
    if (!changes(record)) {
      const prior = await sql(db,`SELECT score,total FROM quiz_attempts WHERE user_id=? AND lesson_id=? AND attempt_id=?`,
        user.id,lesson.id,attempt).first();
      if (!prior || prior.score!==score || prior.total!==total) fail(409,'Percobaan sudah dicatat. Buka ulang materi untuk mencoba lagi.');
    }
  }
  return json({passed,score,total,results});
}

async function dashboard(db,uid) {
  const [progress,mail,best,subscription] = await Promise.all([
    sql(db,'SELECT lesson_id FROM progress WHERE user_id=?',uid).all(),
    sql(db,`SELECT id,direction,subject,body,created_at,read_at FROM messages
      WHERE user_id=? ORDER BY id DESC LIMIT 50`,uid).all(),
    sql(db,'SELECT lesson_id,MAX(100 * score / total) AS percent FROM quiz_attempts WHERE user_id=? GROUP BY lesson_id',uid).all(),
    activeSubscription(db,uid)
  ]);
  return json({progress:progress.results.map(row=>row.lesson_id),mail:mail.results,
    best:Object.fromEntries(best.results.map(row=>[row.lesson_id,row.percent])),subscription});
}

async function api(request,env,path) {
  const method = request.method;
  if (!['GET','POST'].includes(method)) fail(405,'Metode tidak didukung.');
  if (path === '/api/lessons' && method === 'GET') return json(curriculum.map(lesson=>publicLesson(lesson)));
  const gateway = path.match(/^\/api\/webhooks\/(midtrans|tripay)$/);
  if (!env.DB) fail(503,'Database belum dikonfigurasi.');
  if (gateway && method === 'POST') return webhook(env,request,gateway[1]);
  let data;
  if (method === 'POST') {
    if (request.headers.get('Origin') !== new URL(request.url).origin) fail(403,'Asal permintaan tidak diizinkan.');
    ({data} = await body(request,path==='/api/payments/submit' ? 710000 : 8192));
  }
  const db = env.DB;
  if (path.startsWith('/api/admin/')) return admin(env,request,path,data);
  if (method==='POST' && ['/api/register','/api/login'].includes(path)) return authenticate(db,request,data,path==='/api/register');
  if (method==='POST' && path==='/api/recovery/reset') return recover(db,request,data);
  const user = await currentUser(db,request);
  if (path==='/api/session' && method==='GET') return json({user:user || null});
  if (path==='/api/quiz' && method==='POST') return quiz(db,user,data);
  if (!user) fail(401,'Masuk untuk melanjutkan.');
  if (path.startsWith('/api/payments')) return billing(env,request,path,data,user);
  if (path==='/api/dashboard' && method==='GET') return dashboard(db,user.id);
  if (path==='/api/lessons/premium' && method==='GET') {
    const subscription = await activeSubscription(db,user.id);
    return json({lessons:subscription ? curriculum.filter(lesson=>lesson.premium).map(lesson=>publicLesson(lesson,true)) : []});
  }
  if (method==='POST') {
    if (path==='/api/logout') return logout(db,request);
    if (path==='/api/recovery/rotate' || path==='/api/password') return accountPassword(db,request,user,data,path.endsWith('/rotate'));
    if (path==='/api/mail/read' || path==='/api/mail/send') return mailAction(db,user,data,path.endsWith('/read'));
    if (path==='/api/interest') {
      const plan = text(data,'plan',1,20);
      if (!Object.hasOwn(plans,plan)) fail(400,'Paket tidak tersedia.');
      const created = await sql(db,'INSERT INTO plan_interest VALUES (?,?,?) ON CONFLICT DO NOTHING',user.id,plan,stamp()).run();
      if (changes(created)) await message(db,user.id,'in','Minat paket '+plans[plan].name+' dicatat','Kami mencatat pilihanmu. Kamu belum dikenakan biaya.').run();
      return json({ok:true});
    }
  }
  fail(404,'Halaman tidak ditemukan.');
}

function secure(request,response) {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('X-Frame-Options','DENY');
  headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (new URL(request.url).protocol==='https:') headers.set('Strict-Transport-Security','max-age=31536000');
  return new Response(response.body,{status:response.status,headers});
}

export default {
  async scheduled(_event,env) {
    const clock=now();
    await env.DB.batch([
      sql(env.DB,'DELETE FROM rate_limits WHERE bucket<?',clock-86400),
      sql(env.DB,'DELETE FROM admin_sessions WHERE expires<=?',clock),
      sql(env.DB,'DELETE FROM sessions WHERE expires<=?',clock),
      sql(env.DB,`UPDATE payments SET evidence=NULL,evidence_type=NULL
        WHERE status IN ('approved','rejected') AND verified_at<? AND evidence IS NOT NULL`,clock-90*86400)
    ]);
  },
  async fetch(request,env) {
    const url = new URL(request.url);
    let response;
    try {
      if (url.pathname.startsWith('/api/')) {
        response = await api(request,env,url.pathname);
      } else if (request.method==='GET' || request.method==='HEAD') {
        const asset = Object.hasOwn(pages,url.pathname) ? pages[url.pathname] : url.pathname;
        if (asset!==url.pathname) url.pathname=asset;
        response = await env.ASSETS.fetch(new Request(url,request));
        if (privatePages.has(asset)) {
          const headers=new Headers(response.headers);
          headers.set('Cache-Control','no-store');
          response=new Response(response.body,{status:response.status,headers});
        }
      } else fail(405,'Metode tidak didukung.');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Request failed',request.method,url.pathname,error.name);
      response=json({error:error instanceof HttpError ? error.message : 'Layanan sedang mengalami gangguan.'},
        error.status===429 ? {'Retry-After':'900'} : {},error instanceof HttpError ? error.status : 500);
    }
    return secure(request,response);
  }
};
