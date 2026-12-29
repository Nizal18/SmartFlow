// Local account-based authentication for NexFlow. Not a public identity provider.
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, randomUUID, scrypt, timingSafeEqual, createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {localDB} from './db-test-adapter.mjs';
import worker from '../worker/index.js';

const derive=promisify(scrypt);
const params={N:32768,r:8,p:3,maxmem:64*1024*1024};
const SESSION_MS=12*60*60*1000, COOKIE='nexflow_v5_session';
const digest=x=>createHash('sha256').update(x).digest('hex');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const emailOK=x=>typeof x==='string'&&x.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(x);
const passwordOK=x=>typeof x==='string'&&Array.from(x).length>=12&&Array.from(x).length<=128&&Buffer.byteLength(x,'utf8')<=512;
const nameOK=x=>typeof x==='string'&&x.trim().length>=2&&x.trim().length<=80&&!/[\x00-\x1f\x7f]/.test(x);
const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()','X-Frame-Options':'DENY'};
const authCSP="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const sessionCookie=token=>COOKIE+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.floor(SESSION_MS/1000);
const clearCookie=COOKIE+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
function tokenFrom(req){
 const matches=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
 if(matches.length!==1)return null;
 const value=matches[0].slice(COOKIE.length+1);
 return /^[a-f0-9]{64}$/.test(value)?value:null;
}
const css=`
:root{color-scheme:light;font-family:Inter,Arial,sans-serif;color:#102a43;background:#f2f5f8}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;grid-template-columns:minmax(300px,44%) 1fr}
aside{background:#102a43;color:white;padding:clamp(32px,6vw,80px);display:flex;flex-direction:column;justify-content:space-between}
.brand{display:flex;align-items:center;gap:12px;font-weight:800;font-size:26px}.logo{display:grid;place-items:center;background:#0d9488;border-radius:12px;width:46px;height:46px;font-weight:900}
aside h1{font-size:clamp(34px,4.5vw,60px);line-height:1.08;letter-spacing:-1.8px;margin:42px 0 20px}aside p{color:#c2d3e0;font-size:17px;line-height:1.65;max-width:420px}.aside-note{font-size:13px;color:#b0c7d8}
main{display:grid;place-items:center;padding:32px 24px}.panel{max-width:440px;width:100%;padding:32px;background:white;border:1px solid #dce4eb;border-radius:20px;box-shadow:0 14px 40px #18374e11}
h2{font-size:30px;margin:0 0 8px;letter-spacing:-.7px}p{color:#52697d;line-height:1.5}label{display:block;font-size:14px;font-weight:700;margin:18px 0 7px}
input{width:100%;height:46px;padding:11px;border:1px solid #b9cbd7;border-radius:8px;font:inherit;background:#fff;color:#102a43}
input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #14b8a6;outline-offset:3px}
button{background:#087e76;color:white;width:100%;border:0;border-radius:9px;padding:14px;font:inherit;font-weight:700;cursor:pointer;margin:22px 0 4px}
button:hover{background:#006f68}a{color:#087e76;font-weight:700;text-decoration:underline}small{display:block;color:#52697d;font-size:13px;line-height:1.5;margin-top:7px}.error{background:#fff1f0;color:#9a2a25;border:1px solid #f3c9c6;border-radius:8px;padding:12px;font-size:14px}.footer{font-size:14px;text-align:center;margin-bottom:0}
@media(max-width:760px){body{display:block}aside{padding:24px}aside h1{font-size:30px;margin:18px 0 8px}aside p{font-size:14px;margin:0 0 12px}.aside-note{display:none}.panel{padding:24px}main{padding:24px 16px}}
`;
function page(mode,error=''){
 const registering=mode==='register',logout=mode==='logout';
 const title=logout?'Sign out?':registering?'Create your account':'Welcome back';
 const subtitle=logout?'This ends your current session.':registering?'Create your personal NexFlow workspace.':'Sign in to manage your projects and tasks.';
 const inputs=logout?'':(registering?'<label for="name">Full name</label><input id="name" name="name" autocomplete="name" maxlength="80" required>':'')+'<label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="'+(registering?'new-password':'current-password')+'" maxlength="256" '+(registering?'minlength="12" ':'')+'required>'+(registering?'<small>Use a unique passphrase with at least 12 characters. Do not reuse your real account password.</small>':'')+(registering?'<label for="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" maxlength="256" required>':'');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | NexFlow</title><style>'+css+'</style></head><body><aside><div><div class="brand"><span class="logo" aria-hidden="true">N</span>NexFlow.</div><h1>Make progress<br>together.</h1><p>Plan projects, assign work and keep your team moving in one focused workspace.</p></div><div class="aside-note">NexFlow V5 Â· Local development</div></aside><main><section class="panel"><h2>'+title+'</h2><p>'+subtitle+'</p>'+(error?'<div role="alert" class="error">'+esc(error)+'</div>':'')+'<form method="post" action="/auth/'+mode+'">'+inputs+'<button type="submit">'+(logout?'Sign out':registering?'Create account':'Sign in')+'</button></form><p class="footer">'+(logout?'<a href="/">Return to workspace</a>':registering?'Already have an account? <a href="/login">Sign in</a>':'New to NexFlow? <a href="/register">Create account</a>')+'</p><small>Local testing only. Email addresses are not verified or sent to an external service.</small></section></main></body></html>';
}
function html(res,mode,error='',status=200){
 res.writeHead(status,{...common,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':authCSP});res.end(page(mode,error));
}
function json(res,status,obj){res.writeHead(status,{...common,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
function redirect(res,path,cookie){res.writeHead(303,{...common,Location:path,...(cookie?{'Set-Cookie':cookie}:{})});res.end()}
async function body(req,max){
 const length=Number(req.headers['content-length']||0);
 if(length>max)throw Object.assign(Error('Request too large'),{status:413});
 let size=0;const chunks=[];
 for await(const c of req){size+=c.length;if(size>max)throw Object.assign(Error('Request too large'),{status:413});chunks.push(c)}
 return Buffer.concat(chunks);
}
function fields(buf){
 const values=new URLSearchParams(buf.toString('utf8')), result=Object.create(null);
 for(const [k,v] of values){if(Object.hasOwn(result,k))throw Object.assign(Error('Invalid form'),{status:400});result[k]=v}
 return result;
}
export function createLocalAuthServer(dbPath){
 if(typeof dbPath!=='string'||dbPath===':memory:')throw Error('Use a separate V5 database file.');
 const env={DB:localDB(dbPath)};
 const db=new DatabaseSync(dbPath);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS local_auth_users(
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS local_auth_sessions(
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES local_auth_users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS local_auth_sessions_user ON local_auth_sessions(user_id);
 CREATE INDEX IF NOT EXISTS local_auth_sessions_expiry ON local_auth_sessions(expires_at);`);
 let pending=0;const attempts=new Map();let windowStart=Date.now(),globalCount=0;
 // All clients are on loopback. Bound hashing concurrency and attempts; not a public rate limiter.
 function allowed(email){
  const now=Date.now();if(now-windowStart>=15*60*1000){windowStart=now;globalCount=0;attempts.clear()}
  if(globalCount>=100||pending>=3)return false;
  const count=attempts.get(email)||0;if(count>=12)return false;
  attempts.set(email,count+1);globalCount++;return true;
 }
 function current(req){
  const token=tokenFrom(req);if(!token)return null;
  return db.prepare('SELECT u.id,u.email,u.name FROM local_auth_sessions s JOIN local_auth_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').get(digest(token),Date.now())||null;
 }
 function issue(userId){
  const token=randomBytes(32).toString('hex'),now=Date.now();
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('DELETE FROM local_auth_sessions WHERE expires_at<=?').run(now);
   db.prepare('DELETE FROM local_auth_sessions WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM local_auth_sessions WHERE user_id=? ORDER BY created_at DESC, token_hash DESC LIMIT 9)').run(userId,userId);
   db.prepare('INSERT INTO local_auth_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').run(digest(token),userId,now+SESSION_MS,now);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
  return token;
 }
 const server=http.createServer(async(req,res)=>{
  try{
   const host=req.headers.host, port=server.address().port;
   if(host!=='127.0.0.1:'+port&&host!=='localhost:'+port){json(res,403,{error:'Local requests only'});return}
   const origin='http://'+host,url=new URL(req.url,origin),method=req.method||'GET';
   if(url.origin!==origin){json(res,403,{error:'Invalid target'});return}
   // Browser forms and mutation fetches must be same-origin; prevent neighboring-port cross-origin writes.
   if(!['GET','HEAD'].includes(method)&&(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')){json(res,403,{error:'Invalid origin'});return}
   const path=url.pathname,user=current(req);
   if(method==='GET'&&path==='/health'){json(res,200,{ok:true,mode:'local-auth'});return}
   if(method==='GET'&&(path==='/login'||path==='/register')){
    if(user){redirect(res,'/');return}html(res,path==='/login'?'login':'register');return
   }
   if(method==='GET'&&(path==='/signout-with-chatgpt'||path==='/logout')){
    if(!user){redirect(res,'/login',clearCookie);return}html(res,'logout');return
   }
   if(method==='POST'&&path==='/auth/logout'){
    const token=tokenFrom(req);if(token)db.prepare('DELETE FROM local_auth_sessions WHERE token_hash=?').run(digest(token));
    redirect(res,'/login',clearCookie);return
   }
   if(method==='POST'&&(path==='/auth/register'||path==='/auth/login')){
    const mode=path.split('/').at(-1),registering=mode==='register';
    if(user){redirect(res,'/');return}
    if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){json(res,415,{error:'Form encoding required'});return}
    const data=fields(await body(req,8192)),email=(data.email||'').trim().toLowerCase(),password=data.password||'';
    if(!emailOK(email)||!passwordOK(password)||(registering&&(!nameOK(data.name)||data.confirm!==password))){
     html(res,mode,registering?'Enter a valid name and email, and two matching passwords of at least 12 characters.':'Invalid email or password.',400);return
    }
    if(!allowed(email)){html(res,mode,'Too many attempts. Please try again later.',429);return}
    pending++;
    try{
     if(registering){
      const id=randomUUID(),salt=randomBytes(16).toString('hex'),hash=(await derive(password,salt,64,params)).toString('hex'),name=data.name.trim();
      const initial={name:'Personal workspace',profile:'',theme:'light',projects:[],tasks:[],members:[{id:randomUUID(),name:'You',role:'Owner'}],activity:[]};
      db.exec('BEGIN IMMEDIATE');
      let duplicate=false;
      try{
       const inserted=db.prepare('INSERT INTO local_auth_users(id,email,name,salt,password_hash,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING').run(id,email,name,salt,hash,Date.now());
       if(inserted.changes!==1){duplicate=true;db.exec('ROLLBACK')}
       else{db.prepare('INSERT INTO workspace_state(user_id,data,version,updated_at) VALUES(?,?,1,?)').run(id,JSON.stringify(initial),new Date().toISOString());db.exec('COMMIT')}
      }catch(e){db.exec('ROLLBACK');throw e}
      if(duplicate){html(res,mode,'Could not create this account. Try signing in or use another email.',409);return}
      redirect(res,'/',sessionCookie(issue(id)));return;
     }
     const record=db.prepare('SELECT id,salt,password_hash FROM local_auth_users WHERE email=?').get(email);
     const hash=await derive(password,record?.salt||'00000000000000000000000000000000',64,params);
     const expected=record?Buffer.from(record.password_hash,'hex'):Buffer.alloc(64);
     if(!timingSafeEqual(hash,expected)||!record){html(res,mode,'Invalid email or password.',401);return}
     redirect(res,'/',sessionCookie(issue(record.id)));return;
    }finally{pending--}
   }
   if(!user){if(path.startsWith('/api/'))json(res,401,{error:'Authentication required'});else redirect(res,'/login');return}
   if(path!=='/'&&!path.startsWith('/api/')){json(res,404,{error:'Not found'});return}
   const headers=new Headers(req.headers);
   for(const k of [...headers.keys()])if(k.startsWith('oai-authenticated-user-'))headers.delete(k);
   // Only the validated session supplies identity. Never trust a browser-supplied identity header.
   headers.set('oai-authenticated-user-id',user.id);
   headers.set('oai-authenticated-user-email',user.email);
   headers.set('oai-authenticated-user-full-name',encodeURIComponent(user.name));
   headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');
   headers.delete('cookie');
   const payload=['GET','HEAD'].includes(method)?undefined:await body(req,1_100_000);
   const r=await worker.fetch(new Request(url,{method,headers,...(payload!==undefined?{body:payload}:{})}),env);
   const out={...Object.fromEntries(r.headers),...common};
   if(out['content-security-policy'])out['content-security-policy']+='; frame-ancestors \'none\'';
   res.writeHead(r.status,out);res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?'Invalid or oversized request':'Local request failed'});else res.end()}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;
 return {server,closeDB(){db.close();env.DB.close()}};
}

