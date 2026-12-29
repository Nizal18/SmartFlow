import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFirebaseAuthServer} from './firebase-auth.mjs';
const projectId='mock-nexflow',apiKey='AIza'+'a'.repeat(35),users=new Map(),tokens=new Map(),mail=[];
let seq=0, badAudience=false, invalidToken=false, offline=false;
const password='Mock-only passphrase 456!';
const success=data=>Response.json(data);
const failure=message=>Response.json({error:{message}},{status:400});
function issue(u){
 const now=Math.floor(Date.now()/1000),idToken='e30.'+Buffer.from(JSON.stringify({aud:badAudience?'wrong-project':projectId,iss:'https://securetoken.google.com/'+projectId,sub:u.localId,exp:now+3600,auth_time:now,nonce:++seq})).toString('base64url')+'.mock';
 tokens.set(idToken,u);return {idToken,localId:u.localId,email:u.email};
}
async function fakeFirebase(url,options){
 if(offline)throw Error('offline');
 const endpoint=new URL(url);assert.equal(endpoint.hostname,'identitytoolkit.googleapis.com');assert.equal(endpoint.searchParams.get('key'),apiKey);
 const op=endpoint.pathname.split(':').at(-1),d=JSON.parse(options.body),u=tokens.get(d.idToken);
 switch(op){
  case 'signUp':{
   if(users.has(d.email))return failure('EMAIL_EXISTS');
   const user={localId:'mock-user-'+(++seq),email:d.email,password:d.password,emailVerified:false,displayName:''};users.set(d.email,user);return success(issue(user));
  }
  case 'signInWithPassword':{const user=users.get(d.email);return user?.password===d.password?success(issue(user)):failure('INVALID_LOGIN_CREDENTIALS')}
  case 'update':if(!u)return failure('INVALID_ID_TOKEN');u.displayName=d.displayName;return success(issue(u));
  case 'lookup':if(!u||invalidToken)return failure('INVALID_ID_TOKEN');return success({users:[{localId:u.localId,email:u.email,emailVerified:u.emailVerified,displayName:u.displayName,disabled:u.disabled}]});
  case 'sendOobCode':if(d.requestType==='VERIFY_EMAIL'&&!u)return failure('INVALID_ID_TOKEN');mail.push({type:d.requestType,email:u?.email||d.email});return success({});
  default:throw Error('Unexpected endpoint '+op);
 }
}
const dir=mkdtempSync(join(tmpdir(),'nexflow-v6-test-')),dbPath=join(dir,'test.sqlite');
let runtime,base;
async function start(){
 runtime=createFirebaseAuthServer(dbPath,{projectId,apiKey,fetchImpl:fakeFirebase});
 await new Promise((resolve,reject)=>{runtime.server.once('error',reject);runtime.server.listen(0,'127.0.0.1',resolve)});
 base='http://127.0.0.1:'+runtime.server.address().port;
}
async function stop(){if(runtime){const r=runtime;runtime=null;await new Promise(resolve=>r.server.close(resolve));r.closeDB()}}
async function request(path,{method='GET',cookie,form,data,headers={}}={}){
 return fetch(base+path,{method,redirect:'manual',headers:{...(method!=='GET'?{Origin:base}:{}),...(cookie?{Cookie:cookie}:{}),...(form?{'Content-Type':'application/x-www-form-urlencoded'}:data?{'Content-Type':'application/json'}:{}),...headers},...(form?{body:new URLSearchParams(form)}:data?{body:JSON.stringify(data)}:{})});
}
async function expect(status,path,options){const r=await request(path,options);assert.equal(r.status,status,await r.clone().text());return r}
function cookie(r){const c=r.headers.get('set-cookie');assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);assert.match(c,/nexflow_v6_session=[a-f0-9]{64}/);return c.split(';')[0]}
const post=(form,cookie)=>({method:'POST',form,cookie});
const register=(name,email)=>({name,email,password,confirm:password});
try{
 await start();
 assert.equal((await expect(303,'/')).headers.get('location'),'/login');
 await expect(401,'/api/workspace',{headers:{'oai-authenticated-user-id':'forged'}});
 await expect(403,'/auth/register',{...post(register('Owner','owner@example.test')),headers:{Origin:'https://evil.example'}});
 const ownerResult=await expect(303,'/auth/register',post(register('Owner Test','owner@example.test'))),owner=cookie(ownerResult);
 assert.match(ownerResult.headers.get('location'),/^\/verify/);
 assert.equal(mail.at(-1).type,'VERIFY_EMAIL');
 await expect(200,'/verify',{cookie:owner});
 await expect(429,'/auth/verify',post({},owner));
 await expect(403,'/api/workspace',{cookie:owner});
 await expect(403,'/api/teams/join',{method:'POST',cookie:owner,data:{code:'fake'}});
 users.get('owner@example.test').emailVerified=true;
 const a=await (await expect(200,'/api/workspace',{cookie:owner})).json();
 assert.equal(a.user.name,'Owner Test');assert.equal(a.data.projects.length,0);
 a.data.name='Private owner';await expect(200,'/api/workspace',{method:'PUT',cookie:owner,data:a});
 const member=cookie(await expect(303,'/auth/register',post(register('Member Test','member@example.test'))));
 users.get('member@example.test').emailVerified=true;
 const m=await (await expect(200,'/api/workspace',{cookie:member,headers:{'oai-authenticated-user-id':'firebase:'+users.get('owner@example.test').localId,'oai-authenticated-user-full-name':'Forged'}})).json();
 assert.equal(m.data.name,'Personal workspace');assert.equal(m.user.name,'Member Test');
 const team=await (await expect(201,'/api/teams',{method:'POST',cookie:owner,data:{name:'Test Team'}})).json(),path='/api/teams/'+team.id;
 await expect(404,path,{cookie:member});
 const invite=await (await expect(201,path+'/invites',{method:'POST',cookie:owner,data:{email:'member@example.test',role:'Member'}})).json();
 users.get('member@example.test').emailVerified=false;
 await expect(403,'/api/teams/join',{method:'POST',cookie:member,data:{code:invite.code}});
 users.get('member@example.test').emailVerified=true;
 await expect(200,'/api/teams/join',{method:'POST',cookie:member,data:{code:invite.code}});
 await expect(200,path,{cookie:member});
 await expect(400,'/auth/login',post({email:'owner@example.test',password:'incorrect'}));
 badAudience=true;await expect(400,'/auth/login',post({email:'owner@example.test',password}));badAudience=false;
 await expect(200,'/auth/forgot',post({email:'owner@example.test'}));assert.equal(mail.at(-1).type,'PASSWORD_RESET');
 offline=true;await expect(503,'/api/workspace',{cookie:owner});offline=false;
 invalidToken=true;await expect(401,'/api/workspace',{cookie:member});invalidToken=false;
 await expect(401,'/api/workspace',{cookie:member});
 await expect(200,'/signout-with-chatgpt',{cookie:owner});
 await expect(403,'/auth/logout',{...post({},owner),headers:{Origin:'https://evil.example'}});
 await expect(303,'/auth/logout',post({},owner));await expect(401,'/api/workspace',{cookie:owner});
 await stop();await start();
 const newCookie=cookie(await expect(303,'/auth/login',post({email:'owner@example.test',password})));
 assert.equal((await (await expect(200,'/api/workspace',{cookie:newCookie})).json()).data.name,'Private owner');
 users.get('owner@example.test').disabled=true;await expect(401,'/api/workspace',{cookie:newCookie});
 console.log('PASS: mocked Firebase registration, email verification gate, resend cooldown, password reset, login, cross-account isolation, invitations, origin checks, spoofed identity rejection, invalid project and token rejection, provider failure, logout, disabled account rejection and persistent workspace.');
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
