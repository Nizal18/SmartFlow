// NexFlow V6 — Firebase Auth REST bridge, loopback ONLY.
import http from 'node:http';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {localDB} from './db-test-adapter.mjs';
import worker from '../worker/index.js';

const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const COOKIE='nexflow_v6_session', MAX_SESSION=55*60*1000;
const digest=x=>createHash('sha256').update(x).digest('hex');
const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()','X-Frame-Options':'DENY'};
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
const field=(label,name,type='text',extra='')=>'<label for="'+name+'">'+label+'</label><input id="'+name+'" name="'+name+'" type="'+type+'" '+extra+' required>';
const pages={
 login:['Welcome back','Sign in to your NexFlow workspace.',field('Email address','email','email','autocomplete="email" maxlength="254"')+field('Password','password','password','autocomplete="current-password" maxlength="256"'),'Sign in','New to NexFlow? <a href="/register">Create account</a><br><a href="/forgot">Forgot password?</a>'],
 register:['Create your account','Create a personal workspace. Verify your email before accessing it.',field('Full name','name','text','autocomplete="name" maxlength="80"')+field('Email address','email','email','autocomplete="email" maxlength="254"')+field('Password','password','password','autocomplete="new-password" minlength="12" maxlength="128"')+'<small>Use a unique password of at least 12 characters.</small>'+field('Confirm password','confirm','password','autocomplete="new-password" minlength="12" maxlength="128"'),'Create account','Already registered? <a href="/login">Sign in</a>'],
 forgot:['Reset your password','Enter your account email. Firebase will send a reset link if eligible.',field('Email address','email','email','autocomplete="email" maxlength="254"'),'Send reset link','<a href="/login">Back to sign in</a>'],
 verify:['Verify your email','Open the verification email, follow its link, then return here. Check your spam folder too.','', 'Resend verification email','<a href="/">I have verified my email — continue</a><br><a href="/logout">Sign out</a>'],
 logout:['Sign out?','This ends your local session.','', 'Sign out','<a href="/">Return to workspace</a>']
};
function page(res,mode,notice='',status=200){
 const [title,subtitle,inputs,button,links]=pages[mode];
 res.writeHead(status,{...common,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});
 res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | NexFlow</title><style>'+css+'</style></head><body><aside><div><div class="brand"><span class="logo" aria-hidden="true">N</span>NexFlow.</div><h1>Make progress<br>together.</h1><p>Plan projects, assign work and keep your team moving in one focused workspace.</p></div><div class="aside-note">NexFlow V6 · Firebase authentication · Local development</div></aside><main><section class="panel"><h2>'+title+'</h2><p>'+subtitle+'</p>'+(notice?'<div role="status" class="error">'+esc(notice)+'</div>':'')+'<form method="post" action="/auth/'+mode+'">'+inputs+'<button type="submit">'+button+'</button></form><p class="footer">'+links+'</p></section></main></body></html>');
}
function json(res,status,obj){res.writeHead(status,{...common,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
function redirect(res,path,cookie){res.writeHead(303,{...common,Location:path,...(cookie?{'Set-Cookie':cookie}:{})});res.end()}
const clearCookie=COOKIE+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
function tokenFrom(req){
 const list=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
 return list.length===1&&/^[a-f0-9]{64}$/.test(list[0].slice(COOKIE.length+1))?list[0].slice(COOKIE.length+1):null;
}
async function body(req,max){
 if(Number(req.headers['content-length']||0)>max)throw fail('Request too large',413);
 let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>max)throw fail('Request too large',413);chunks.push(c)}return Buffer.concat(chunks);
}
async function form(req){
 if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))throw fail('Form encoding required',415);
 const data=Object.create(null);
 for(const [k,v] of new URLSearchParams((await body(req,8192)).toString('utf8'))){if(Object.hasOwn(data,k))throw fail('Invalid form');data[k]=v}return data;
}
const emailOK=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&!/[\x00-\x1f\x7f]/.test(x);
const nameOK=x=>typeof x==='string'&&x.trim().length>=2&&x.trim().length<=80&&!/[\x00-\x1f\x7f]/.test(x);
const passwordOK=x=>typeof x==='string'&&x.length>=1&&x.length<=256&&Buffer.byteLength(x)<=1024;
const uidOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function createFirebaseAuthServer(dbPath,{projectId,apiKey,fetchImpl=globalThis.fetch}){
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(projectId)||!/^AIza[A-Za-z0-9_-]{30,50}$/.test(apiKey))throw Error('Invalid Firebase web configuration.');
 const env={DB:localDB(dbPath)}, sessions=new Map(), attempts=new Map();
 let windowStart=Date.now(),globalCount=0,pending=0;
 async function firebase(op,data){
  let res,out;
  try{
   res=await fetchImpl('https://identitytoolkit.googleapis.com/v1/accounts:'+op+'?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(10000),redirect:'error'});
   out=await res.json();
  }catch{throw fail('Firebase is unavailable. Check your internet connection and try again.',503)}
  if(!res.ok){
   const code=String(out?.error?.message||'').split(' : ')[0];
   const err=fail('Firebase request failed.',res.status===429||code==='TOO_MANY_ATTEMPTS_TRY_LATER'?429:res.status>=500?503:400);
   err.firebaseCode=code;throw err;
  }
  return out;
 }
 // Claims are only preliminary checks. Trust identity only after Google's authenticated
 // accounts:lookup validates the token and returns the matching account.
 function claims(idToken){
  try{
   const parts=idToken.split('.');if(parts.length!==3)throw Error();
   const p=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8')),now=Math.floor(Date.now()/1000);
   if(p.aud!==projectId||p.iss!=='https://securetoken.google.com/'+projectId||!uidOK(p.sub)||!Number.isFinite(p.exp)||p.exp<=now||!Number.isFinite(p.auth_time)||p.auth_time>now+60)throw Error();
   return p;
  }catch{throw fail('Invalid or expired Firebase session.',401)}
 }
 async function lookup(idToken){
  const p=claims(idToken);
  let r;
  try{r=await firebase('lookup',{idToken})}catch(e){
   if(['INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_DISABLED','USER_NOT_FOUND','INVALID_REFRESH_TOKEN','CREDENTIAL_TOO_OLD_LOGIN_AGAIN'].includes(e.firebaseCode))throw fail('Session expired. Sign in again.',401);
   throw fail('Could not validate Firebase session. Try again.',503);
  }
  const u=r.users?.length===1?r.users[0]:null;
  if(!u||u.localId!==p.sub||u.disabled===true||!emailOK(u.email)||(u.validSince&&p.auth_time<Number(u.validSince)))throw fail('Invalid Firebase session.',401);
  return {id:'firebase:'+u.localId,email:u.email.trim().toLowerCase(),name:nameOK(u.displayName)?u.displayName.trim():u.email.split('@')[0].slice(0,80),verified:u.emailVerified===true};
 }
 function allowed(key){
  const now=Date.now();if(now-windowStart>=15*60*1000){windowStart=now;globalCount=0;attempts.clear()}
  const count=attempts.get(key)||0;
  if(globalCount>=100||pending>=4||count>=10)return false;
  attempts.set(key,count+1);globalCount++;return true;
 }
 function issue(result,req){
  const p=claims(result.idToken),now=Date.now(),expires=Math.min(p.exp*1000,now+MAX_SESSION);
  for(const [k,s] of sessions)if(s.expires<=now)sessions.delete(k);
  const old=tokenFrom(req);if(old)sessions.delete(digest(old));
  if(sessions.size>=100)throw fail('Too many local sessions. Sign out or restart the server.',429);
  const token=randomBytes(32).toString('hex');
  sessions.set(digest(token),{idToken:result.idToken,expires,lastMail:0});
  return {cookie:COOKIE+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.floor((expires-now)/1000),session:sessions.get(digest(token))};
 }
 function getSession(req){
  const token=tokenFrom(req);if(!token)return null;
  const key=digest(token),s=sessions.get(key);
  if(s&&s.expires>Date.now())return s;
  sessions.delete(key);return null;
 }
 async function sendVerification(s){
  if(Date.now()-s.lastMail<60000)throw fail('Wait at least 60 seconds before requesting another email.',429);
  s.lastMail=Date.now();
  await firebase('sendOobCode',{requestType:'VERIFY_EMAIL',idToken:s.idToken});
 }
 async function initWorkspace(user){
  const initial={name:'Personal workspace',profile:'',theme:'light',projects:[],tasks:[],members:[{id:randomUUID(),name:'You',role:'Owner'}],activity:[]};
  await env.DB.prepare('INSERT INTO workspace_state(user_id,data,version,updated_at) VALUES(?,?,1,?) ON CONFLICT(user_id) DO NOTHING').bind(user.id,JSON.stringify(initial),new Date().toISOString()).run();
 }
 const server=http.createServer(async(req,res)=>{
  try{
   const host=req.headers.host,port=server.address().port;
   if(host!=='127.0.0.1:'+port&&host!=='localhost:'+port){json(res,403,{error:'Local requests only'});return}
   const origin='http://'+host,url=new URL(req.url,origin),method=req.method||'GET',path=url.pathname;
   if(url.origin!==origin||!req.url.startsWith('/')||req.url.startsWith('//')){json(res,403,{error:'Invalid target'});return}
   if(!['GET','HEAD'].includes(method)&&(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')){json(res,403,{error:'Invalid origin'});return}
   if(method==='GET'&&path==='/health'){json(res,200,{ok:true,mode:'firebase-auth-local'});return}
   const s=getSession(req);
   if(method==='GET'&&['/login','/register','/forgot'].includes(path)){page(res,path.slice(1));return}
   if(method==='GET'&&['/logout','/signout-with-chatgpt'].includes(path)){page(res,'logout');return}
   if(method==='POST'&&path==='/auth/logout'){
    const token=tokenFrom(req);if(token)sessions.delete(digest(token));
    redirect(res,'/login',clearCookie);return;
   }
   if(method==='POST'&&['/auth/register','/auth/login','/auth/forgot'].includes(path)){
    const mode=path.split('/').at(-1),data=await form(req),email=(data.email||'').trim().toLowerCase(),password=data.password||'';
    if(!emailOK(email)||(mode!=='forgot'&&!passwordOK(password))||(mode==='register'&&(!nameOK(data.name)||password.length<12||password.length>128||password!==data.confirm))){
     page(res,mode,'Check your email and form fields. Registration requires two matching passwords of at least 12 characters.',400);return;
    }
    if(!allowed(email)){page(res,mode,'Too many attempts. Try again later.',429);return}
    pending++;
    try{
     if(mode==='forgot'){
      try{await firebase('sendOobCode',{requestType:'PASSWORD_RESET',email})}catch(e){if(e.status===503||e.status===429)throw e}
      page(res,mode,'If an eligible account exists, check your inbox for a password reset email.');return;
     }
     let result=await firebase(mode==='register'?'signUp':'signInWithPassword',{email,password,returnSecureToken:true});
     if(mode==='register'){
      try{const updated=await firebase('update',{idToken:result.idToken,displayName:data.name.trim(),returnSecureToken:true});if(updated.idToken)result=updated}catch{/* account exists even if profile update fails */}
     }
     const user=await lookup(result.idToken);
     const issued=issue(result,req);
     if(!user.verified){
      let sent=false;
      if(mode==='register')try{await sendVerification(issued.session);sent=true}catch{/* allow explicit resend after cooldown */}
      redirect(res,'/verify'+(sent?'?sent=1':''),issued.cookie);return;
     }
     redirect(res,'/',issued.cookie);return;
    }catch(e){
     const msg=e.status===503?'Firebase is unavailable. Try again later.':e.status===429?'Too many attempts. Try again later.':mode==='register'?'Unable to create account. If you already registered, sign in.':mode==='forgot'?'Unable to send reset email. Try again later.':'Unable to sign in. Check your email and password.';
     page(res,mode,msg,e.status===503||e.status===429?e.status:400);return;
    }finally{pending--}
   }
   let user;
   if(s)try{user=await lookup(s.idToken)}catch(e){
    if(e.status!==401)throw e;
    const token=tokenFrom(req);if(token)sessions.delete(digest(token));
   }
   if(!user){
    if(path.startsWith('/api/'))json(res,401,{error:'Sign in again at /login'});
    else redirect(res,'/login',clearCookie);return;
   }
   if(!user.verified){
    if(path.startsWith('/api/')){json(res,403,{error:'Email verification required'});return}
    if(method==='POST'&&path==='/auth/verify'){
     try{await sendVerification(s);page(res,'verify','Verification email requested. Check your inbox.')}catch(e){page(res,'verify',e.status===429?'Please wait before trying again.':'Could not send email. Try again later.',e.status||503)}return;
    }
    if(method==='GET'&&path==='/verify'){page(res,'verify',url.searchParams.get('sent')==='1'?'Verification email requested. Check your inbox.':'');return}
    redirect(res,'/verify');return;
   }
   if(path==='/verify'||path==='/auth/verify'){redirect(res,'/');return}
   if(path!=='/'&&!path.startsWith('/api/')){json(res,404,{error:'Not found'});return}
   await initWorkspace(user);
   const headers=new Headers(req.headers);
   for(const k of [...headers.keys()])if(k.startsWith('oai-authenticated-user-'))headers.delete(k);
   headers.delete('cookie');headers.delete('authorization');
   headers.set('oai-authenticated-user-id',user.id);
   headers.set('oai-authenticated-user-email',user.email);
   headers.set('oai-authenticated-user-full-name',encodeURIComponent(user.name));
   headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');
   const payload=['GET','HEAD'].includes(method)?undefined:await body(req,1_100_000);
   const r=await worker.fetch(new Request(url,{method,headers,...(payload!==undefined?{body:payload}:{})}),env);
   const out={...Object.fromEntries(r.headers),...common};
   if(out['content-security-policy'])out['content-security-policy']+="; frame-ancestors 'none'";
   res.writeHead(r.status,out);res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Local request failed'});else res.end()}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;
 return {server,closeDB(){sessions.clear();env.DB.close()}};
}
