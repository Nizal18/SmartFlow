// Independent HTTPS Worker. Existing core trusts identity headers ONLY from this gate.
import core from '../worker/index.js';
import {authPage} from './auth-pages.js';
import {seoResponse} from './seo-pages.js';
import {zFavicon} from './z-brand.js';
const encoder=new TextEncoder(),decoder=new TextDecoder(),MAX_SESSION=55*60*1000;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const uidOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const emailOK=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&/^[\x21-\x7e]+$/.test(x);
const nameOK=x=>typeof x==='string'&&x.trim().length>=2&&x.trim().length<=80&&!/[\x00-\x1f\x7f]/.test(x);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),x=>Number.parseInt(x,16));
const rand=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
function common(local){return {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()','X-Frame-Options':'DENY',...(!local?{'Strict-Transport-Security':'max-age=31536000'}:{})}}
const authCSP="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; script-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const page=(local,mode,notice='',status=200)=>new Response(authPage(mode,notice),{status,headers:{...common(local),'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':authCSP,'X-Robots-Tag':'noindex, nofollow'}});
const json=(local,status,value)=>new Response(JSON.stringify(value),{status,headers:{...common(local),'Content-Type':'application/json; charset=utf-8'}});
const redirect=(local,path,cookie)=>new Response(null,{status:303,headers:{...common(local),Location:path,...(cookie?{'Set-Cookie':cookie}:{})}});
const cookieName=local=>local?'nexflow_v7_local':'__Host-nexflow_v7';
const cookie=(local,token,age)=>cookieName(local)+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(local?'':'; Secure');
function tokenFrom(req,local){
 const prefix=cookieName(local)+'=',values=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(prefix));
 return values.length===1&&/^[a-f0-9]{64}$/.test(values[0].slice(prefix.length))?values[0].slice(prefix.length):null;
}
async function readBody(req,max){
 if(Number(req.headers.get('content-length')||0)>max)throw fail('Request too large',413);
 const reader=req.body?.getReader();if(!reader)return new Uint8Array();
 let n=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw fail('Request too large',413)}chunks.push(value)}}finally{reader.releaseLock()}
 const buf=new Uint8Array(n);let offset=0;for(const c of chunks){buf.set(c,offset);offset+=c.byteLength}return buf;
}
async function form(req){
 if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('content-type')||''))throw fail('Form encoding required',415);
 const result=Object.create(null);
 for(const [k,v] of new URLSearchParams(decoder.decode(await readBody(req,8192)))){if(Object.hasOwn(result,k))throw fail('Invalid form');result[k]=v}
 return result;
}
async function aesKey(secret){return crypto.subtle.importKey('raw',unhex(secret),{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function encrypt(token,secret,digest){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await aesKey(secret);
 return hex(iv)+'.'+hex(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(digest)},key,encoder.encode(token)));
}
async function decrypt(value,secret,digest){
 try{const [iv,data]=value.split('.');if(!/^[a-f0-9]{24}$/.test(iv)||!/^([a-f0-9]{2})+$/.test(data))throw Error();
 return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:encoder.encode(digest)},await aesKey(secret),unhex(data)));
 }catch{throw fail('Invalid session. Sign in again.',401)}
}
async function firebase(env,fetchImpl,op,data){
 let res,out;
 try{
  res=await fetchImpl('https://identitytoolkit.googleapis.com/v1/accounts:'+op+'?key='+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(10000)});
  out=await res.json();
 }catch{throw fail('Authentication service unavailable. Try again.',503)}
 if(!res.ok){const code=String(out?.error?.message||'').split(' : ')[0],err=fail('Authentication request failed.',res.status===429||code==='TOO_MANY_ATTEMPTS_TRY_LATER'?429:res.status>=500?503:400);err.firebaseCode=code;throw err}
 return out;
}
// Preliminary claim checks are not signature verification. Google accounts:lookup
// must validate the exact token; only matching provider-returned identity is trusted.
function claims(token,project){
 try{const parts=token.split('.');if(parts.length!==3||token.length>12000)throw Error();const s=parts[1].replace(/-/g,'+').replace(/_/g,'/'),p=JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'='))),now=Math.floor(Date.now()/1000);
 if(p.aud!==project||p.iss!=='https://securetoken.google.com/'+project||!uidOK(p.sub)||!Number.isFinite(p.exp)||p.exp<=now||!Number.isFinite(p.auth_time)||p.auth_time>now+60)throw Error();return p
 }catch{throw fail('Invalid or expired session. Sign in again.',401)}
}
async function lookup(env,fetchImpl,token){
 const p=claims(token,env.FIREBASE_PROJECT_ID);let r;
 try{r=await firebase(env,fetchImpl,'lookup',{idToken:token})}catch(e){
 if(['INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_DISABLED','USER_NOT_FOUND','CREDENTIAL_TOO_OLD_LOGIN_AGAIN'].includes(e.firebaseCode))throw fail('Session expired. Sign in again.',401);
 throw fail('Could not validate your session. Try again.',503)}
 const u=r.users?.length===1?r.users[0]:null;
 if(!u||u.localId!==p.sub||u.disabled===true||!emailOK(u.email)||(u.validSince&&p.auth_time<Number(u.validSince)))throw fail('Invalid session. Sign in again.',401);
 return {id:'firebase:'+u.localId,email:u.email.toLowerCase(),name:nameOK(u.displayName)?u.displayName.trim():u.email.split('@')[0].slice(0,80),verified:u.emailVerified===true};
}
async function session(req,env,local){
 const raw=tokenFrom(req,local);if(!raw)return null;
 const digest=await hash(raw),r=await env.DB.prepare('SELECT encrypted_token,expires_at,last_mail_at FROM cloud_auth_sessions WHERE token_hash=? AND expires_at>?').bind(digest,Date.now()).first();
 return r?{digest,token:await decrypt(r.encrypted_token,env.NEXFLOW_SESSION_KEY,digest),expires:r.expires_at}:null;
}
async function revoke(req,env,local){const raw=tokenFrom(req,local);if(raw)await env.DB.prepare('DELETE FROM cloud_auth_sessions WHERE token_hash=?').bind(await hash(raw)).run()}
async function clean(env){
 const now=Date.now();
 await env.DB.batch([env.DB.prepare('DELETE FROM cloud_auth_sessions WHERE token_hash IN (SELECT token_hash FROM cloud_auth_sessions WHERE expires_at<=? LIMIT 100)').bind(now),env.DB.prepare('DELETE FROM cloud_auth_limits WHERE bucket IN (SELECT bucket FROM cloud_auth_limits WHERE expires_at<=? LIMIT 100)').bind(now)]);
}
async function issue(req,env,local,result){
 const now=Date.now(),p=claims(result.idToken,env.FIREBASE_PROJECT_ID),expires=Math.min(p.exp*1000,now+MAX_SESSION),raw=rand(),digest=await hash(raw);
 const encrypted=await encrypt(result.idToken,env.NEXFLOW_SESSION_KEY,digest);
 await revoke(req,env,local);
 await env.DB.prepare('INSERT INTO cloud_auth_sessions(token_hash,encrypted_token,expires_at) VALUES(?,?,?)').bind(digest,encrypted,expires).run();
 return {digest,token:result.idToken,cookie:cookie(local,raw,Math.floor((expires-now)/1000))};
}
async function limit(env,key,max,period=600000){
 // HMAC pseudonymizes IP and email; atomic D1 upsert coordinates multiple Worker isolates.
 const secret=await crypto.subtle.importKey('raw',unhex(env.NEXFLOW_SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const now=Date.now(),end=(Math.floor(now/period)+1)*period,bucket=hex(await crypto.subtle.sign('HMAC',secret,encoder.encode(key+':'+end)));
 const r=await env.DB.prepare('INSERT INTO cloud_auth_limits(bucket,hits,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits').bind(bucket,end,max).first();
 if(!r)throw fail('Too many authentication attempts. Try again later.',429);
}
async function sendVerification(env,fetchImpl,s){
 const r=await env.DB.prepare('UPDATE cloud_auth_sessions SET last_mail_at=? WHERE token_hash=? AND last_mail_at<=? AND expires_at>? RETURNING token_hash').bind(Date.now(),s.digest,Date.now()-60000,Date.now()).first();
 if(!r)throw fail('Wait at least 60 seconds before requesting another email.',429);
 await firebase(env,fetchImpl,'sendOobCode',{requestType:'VERIFY_EMAIL',idToken:s.token});
}
async function init(env,user){
 const initial={name:'Personal workspace',profile:'',theme:'light',projects:[],tasks:[],members:[{id:crypto.randomUUID(),name:'You',role:'Owner'}],activity:[]};
 await env.DB.prepare('INSERT INTO workspace_state(user_id,data,version,updated_at) VALUES(?,?,1,?) ON CONFLICT(user_id) DO NOTHING').bind(user.id,JSON.stringify(initial),new Date().toISOString()).run();
}
export function createWorker(fetchImpl=globalThis.fetch){
 return {async fetch(req,env){
  const url=new URL(req.url),path=url.pathname,method=req.method;
  const local=env.NEXFLOW_LOCAL==='1'&&url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname);
  try{
   if(!local&&url.protocol!=='https:')return json(false,403,{error:'HTTPS required'});
   // The HTTP development exception must never apply to a deployed host.
   if(env.NEXFLOW_LOCAL==='1'&&!local)return json(false,503,{error:'Development configuration not allowed'});
   if(!/^[a-f0-9]{64}$/.test(env.NEXFLOW_SESSION_KEY||'')||!env.DB||!env.FIREBASE_PROJECT_ID||!env.FIREBASE_WEB_API_KEY)return json(local,503,{error:'Server configuration incomplete'});
   if(!['GET','HEAD'].includes(method)&&(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site'))return json(local,403,{error:'Invalid origin'});
   if(method==='GET'&&path==='/health')return json(local,200,{ok:true,mode:'v7'});
   if(['GET','HEAD'].includes(method)&&['/robots.txt','/sitemap.xml'].includes(path))return seoResponse(req,env,common(local),local);
   if(['GET','HEAD'].includes(method)&&path==='/favicon.ico')return zFavicon(method,common(local));
   if(method==='GET'&&['/login','/register','/forgot'].includes(path))return page(local,path.slice(1));
   if(method==='GET'&&['/logout','/signout-with-chatgpt'].includes(path))return page(local,'logout');
   if(method==='POST'&&path==='/auth/logout'){await revoke(req,env,local);return redirect(local,'/login',cookie(local,'',0))}
   if(method==='POST'&&['/auth/login','/auth/register','/auth/forgot'].includes(path)){
    const mode=path.split('/').at(-1),d=await form(req),email=(d.email||'').trim().toLowerCase(),password=d.password||'';
    if(!emailOK(email)||(mode!=='forgot'&&(!password||password.length>256||encoder.encode(password).length>1024))||(mode==='register'&&(!nameOK(d.name)||password.length<12||password.length>128||d.confirm!==password)))return page(local,mode,'Check the form. Registration needs two matching passwords of at least 12 characters.',400);
    try{
     await limit(env,'ip:'+(req.headers.get('CF-Connecting-IP')||'unknown'),30);
     await limit(env,'email:'+email,10);
     await limit(env,'global',200);
     await clean(env);
     if(mode==='forgot'){
      try{await firebase(env,fetchImpl,'sendOobCode',{requestType:'PASSWORD_RESET',email})}catch(e){if(e.status===503||e.status===429)throw e}
      return page(local,mode,'If an eligible account exists, check your inbox for a password reset email.');
     }
     let result=await firebase(env,fetchImpl,mode==='register'?'signUp':'signInWithPassword',{email,password,returnSecureToken:true});
     if(mode==='register'){try{const updated=await firebase(env,fetchImpl,'update',{idToken:result.idToken,displayName:d.name.trim(),returnSecureToken:true});if(updated.idToken)result=updated}catch{/* account exists even if profile update fails */}}
     const user=await lookup(env,fetchImpl,result.idToken),s=await issue(req,env,local,result);
     if(user.verified){await init(env,user);return redirect(local,'/',s.cookie)}
     let sent=false;if(mode==='register')try{await sendVerification(env,fetchImpl,s);sent=true}catch{/* manual resend available after cooldown */}
     return redirect(local,'/verify'+(sent?'?sent=1':''),s.cookie);
    }catch(e){return page(local,mode,e.status===429?'Too many attempts. Try again later.':e.status===503?'Authentication service unavailable. Try again later.':mode==='register'?'Unable to create account. If already registered, sign in.':'Unable to complete request. Check your details.',e.status===429||e.status===503?e.status:400)}
   }
   let s,user;
   try{s=await session(req,env,local);if(s)user=await lookup(env,fetchImpl,s.token)}catch(e){if(e.status!==401)throw e;await revoke(req,env,local)}
   if(!user&&['GET','HEAD'].includes(method)&&path==='/')return seoResponse(req,env,{...common(local),...(tokenFrom(req,local)?{'Set-Cookie':cookie(local,'',0)}:{})},local);
   if(!user)return path.startsWith('/api/')?json(local,401,{error:'Sign in again at /login'}):redirect(local,'/login',cookie(local,'',0));
   if(!user.verified){
    if(path.startsWith('/api/'))return json(local,403,{error:'Email verification required'});
    if(method==='POST'&&path==='/auth/verify'){
     try{await limit(env,'resend:'+user.id,5);await limit(env,'mail-ip:'+(req.headers.get('CF-Connecting-IP')||'unknown'),20);await sendVerification(env,fetchImpl,s);return page(local,'verify','Verification email requested. Check your inbox.')}catch(e){return page(local,'verify',e.status===429?'Please wait before trying again.':'Could not send email. Try again later.',e.status||503)}
    }
    if(method==='GET'&&path==='/verify')return page(local,'verify',url.searchParams.get('sent')==='1'?'Verification email requested. Check your inbox.':'');
    return redirect(local,'/verify');
   }
   if(path==='/verify'||path==='/auth/verify')return redirect(local,'/');
   if(path!=='/'&&!path.startsWith('/api/'))return json(local,404,{error:'Not found'});
   if(method==='GET'&&path==='/')await init(env,user);
   const headers=new Headers(req.headers);
   for(const k of [...headers.keys()])if(k.startsWith('oai-authenticated-user-'))headers.delete(k);
   headers.delete('cookie');headers.delete('authorization');
   headers.set('oai-authenticated-user-id',user.id);headers.set('oai-authenticated-user-email',user.email);
   headers.set('oai-authenticated-user-full-name',encodeURIComponent(user.name));headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');
   const payload=['GET','HEAD'].includes(method)?undefined:await readBody(req,1100000);
   const response=await core.fetch(new Request(url,{method,headers,...(payload!==undefined?{body:payload}:{})}),env);
   const out=new Headers(response.headers);for(const [k,v] of Object.entries(common(local)))out.set(k,v);
   if(out.has('content-security-policy'))out.set('content-security-policy',out.get('content-security-policy')+"; frame-ancestors 'none'");
   out.set('X-Robots-Tag','noindex, nofollow');
   return new Response(response.body,{status:response.status,headers:out});
  }catch(e){return json(local,e.status||503,{error:e.status?e.message:'Service temporarily unavailable'})}
 }};
}
export default createWorker();
