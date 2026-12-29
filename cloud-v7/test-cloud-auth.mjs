import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localDB} from '../scripts/db-test-adapter.mjs';
import {createWorker} from './index.js';

const dir=mkdtempSync(join(tmpdir(),'nexflow-v7-test-')),path=join(dir,'database.sqlite'),db=localDB(path),sql=new DatabaseSync(path);
sql.exec(readFileSync(new URL('./migrations/0003_cloud_auth.sql',import.meta.url),'utf8'));
const env={DB:db,FIREBASE_PROJECT_ID:'mock-nexflow',FIREBASE_WEB_API_KEY:'mock-public-key',NEXFLOW_SESSION_KEY:'aa'.repeat(32),NEXFLOW_LOCAL:'0'};
const base='https://nexflow.example.test',password='Mock-only password 982!',users=new Map(),tokens=new Map(),mail=[];
let seq=0,badAudience=false,offline=false,invalid=false;
const response=data=>Response.json(data),error=message=>Response.json({error:{message}},{status:400});
function issue(u){const now=Math.floor(Date.now()/1000),idToken='e30.'+Buffer.from(JSON.stringify({aud:badAudience?'wrong-project':env.FIREBASE_PROJECT_ID,iss:'https://securetoken.google.com/'+env.FIREBASE_PROJECT_ID,sub:u.localId,exp:now+3600,auth_time:now,nonce:++seq})).toString('base64url')+'.mock';tokens.set(idToken,u);return {idToken,localId:u.localId}}
async function provider(url,options){
 if(offline)throw Error('offline');
 const parsed=new URL(url);assert.equal(parsed.hostname,'identitytoolkit.googleapis.com');const op=parsed.pathname.split(':').at(-1),d=JSON.parse(options.body),u=tokens.get(d.idToken);
 switch(op){
  case 'signUp':{if(users.has(d.email))return error('EMAIL_EXISTS');const a={localId:'user-'+(++seq),email:d.email,password:d.password,emailVerified:false};users.set(d.email,a);return response(issue(a))}
  case 'signInWithPassword':{const a=users.get(d.email);return a?.password===d.password?response(issue(a)):error('INVALID_LOGIN_CREDENTIALS')}
  case 'update':if(!u)return error('INVALID_ID_TOKEN');u.displayName=d.displayName;return response(issue(u));
  case 'lookup':if(!u||invalid)return error('INVALID_ID_TOKEN');return response({users:[{localId:u.localId,email:u.email,emailVerified:u.emailVerified,displayName:u.displayName,disabled:u.disabled}]});
  case 'sendOobCode':if(d.requestType==='VERIFY_EMAIL'&&!u)return error('INVALID_ID_TOKEN');mail.push({type:d.requestType,email:u?.email||d.email});return response({});
  default:throw Error('Unexpected provider operation');
 }
}
let app=createWorker(provider);
async function req(p,{method='GET',cookie,form,data,headers={},origin=base,e=env}={}){
 const r=new Request(origin+p,{method,headers:{...(method!=='GET'?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{}),...(form?{'Content-Type':'application/x-www-form-urlencoded'}:data?{'Content-Type':'application/json'}:{}),...headers},...(form?{body:new URLSearchParams(form)}:data?{body:JSON.stringify(data)}:{})});
 return app.fetch(r,e);
}
async function expect(status,p,o){const r=await req(p,o);assert.equal(r.status,status,await r.clone().text());return r}
const post=(form,cookie)=>({method:'POST',form,cookie});
const register=(name,email)=>({name,email,password,confirm:password});
function session(r){const c=r.headers.get('set-cookie');assert.match(c,/__Host-nexflow_v7=[a-f0-9]{64}/);assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);assert.match(c,/; Secure/);assert.doesNotMatch(c,/Domain=/);return c.split(';')[0]}
try{
 await expect(503,'/health',{e:{...env,NEXFLOW_SESSION_KEY:''}});
 await expect(403,'/health',{origin:'http://nexflow.example.test'});
 await expect(503,'/health',{e:{...env,NEXFLOW_LOCAL:'1'}});
 await expect(200,'/health',{origin:'http://localhost:8787',e:{...env,NEXFLOW_LOCAL:'1'}});
 await expect(401,'/api/workspace',{headers:{'oai-authenticated-user-id':'forged'}});
 await expect(403,'/auth/register',{...post(register('Owner','owner@example.test')),headers:{Origin:'https://evil.example'}});
 const o=await expect(303,'/auth/register',post(register('Owner Test','owner@example.test'))),owner=session(o);assert.match(o.headers.get('location'),/^\/verify/);
 assert.equal(mail.at(-1).type,'VERIFY_EMAIL');await expect(429,'/auth/verify',post({},owner));
 await expect(403,'/api/workspace',{cookie:owner});await expect(403,'/api/teams/join',{method:'POST',cookie:owner,data:{code:'fake'}});
 const record=sql.prepare('SELECT * FROM cloud_auth_sessions').get();assert.match(record.encrypted_token,/^[a-f0-9]{24}\.[a-f0-9]+$/);assert.ok(![...tokens.keys()].includes(record.encrypted_token));assert.ok(!owner.includes(record.token_hash));
 users.get('owner@example.test').emailVerified=true;
 await expect(200,'/',{cookie:owner});
 const a=await (await expect(200,'/api/workspace',{cookie:owner})).json();assert.equal(a.data.projects.length,0);a.data.name='Private owner';
 await expect(200,'/api/workspace',{method:'PUT',cookie:owner,data:a});
 const member=session(await expect(303,'/auth/register',post(register('Member Test','member@example.test'))));
 users.get('member@example.test').emailVerified=true;await expect(200,'/',{cookie:member});
 const m=await (await expect(200,'/api/workspace',{cookie:member,headers:{'oai-authenticated-user-id':'firebase:'+users.get('owner@example.test').localId}})).json();
 assert.equal(m.user.name,'Member Test');assert.equal(m.data.name,'Personal workspace');
 const team=await (await expect(201,'/api/teams',{method:'POST',cookie:owner,data:{name:'Test Team'}})).json(),p='/api/teams/'+team.id;
 await expect(404,p,{cookie:member});const inv=await (await expect(201,p+'/invites',{method:'POST',cookie:owner,data:{email:'member@example.test',role:'Member'}})).json();
 users.get('member@example.test').emailVerified=false;await expect(403,'/api/teams/join',{method:'POST',cookie:member,data:{code:inv.code}});
 users.get('member@example.test').emailVerified=true;await expect(200,'/api/teams/join',{method:'POST',cookie:member,data:{code:inv.code}});
 await expect(200,p,{cookie:member});
 app=createWorker(provider);await expect(200,p,{cookie:member}); // independent Worker isolate
 await expect(400,'/auth/login',post({email:'owner@example.test',password:'wrong password'}));
 badAudience=true;await expect(400,'/auth/login',post({email:'owner@example.test',password}));badAudience=false;
 await expect(200,'/auth/forgot',post({email:'owner@example.test'}));assert.equal(mail.at(-1).type,'PASSWORD_RESET');
 offline=true;await expect(503,'/api/workspace',{cookie:owner});offline=false;
 invalid=true;await expect(401,'/api/workspace',{cookie:member});invalid=false;
 await expect(401,'/api/workspace',{cookie:member});
 await expect(403,'/auth/logout',{...post({},owner),headers:{Origin:'https://evil.example'}});
 await expect(303,'/auth/logout',post({},owner));await expect(401,'/api/workspace',{cookie:owner});
 const c=session(await expect(303,'/auth/login',post({email:'owner@example.test',password})));
 assert.equal((await (await expect(200,'/api/workspace',{cookie:c})).json()).data.name,'Private owner');
 // Corrupt ciphertext and confirm fail-closed; then test expiration and disabled accounts.
 sql.prepare("UPDATE cloud_auth_sessions SET encrypted_token='000000000000000000000000.00'").run();await expect(401,'/api/workspace',{cookie:c});
 const expired=session(await expect(303,'/auth/login',post({email:'member@example.test',password})));
 sql.prepare('UPDATE cloud_auth_sessions SET expires_at=0').run();await expect(401,'/api/workspace',{cookie:expired});
 const disabled=session(await expect(303,'/auth/login',post({email:'member@example.test',password})));
 users.get('member@example.test').disabled=true;await expect(401,'/api/workspace',{cookie:disabled});
 for(let i=0;i<10;i++)await expect(200,'/auth/forgot',post({email:'rate@example.test'}));
 await expect(429,'/auth/forgot',post({email:'rate@example.test'}));
 console.log('PASS: cloud Worker HTTPS, secure cookie, encrypted revocable cross-instance sessions, registration, verification, cooldown, reset, login, logout, session expiration/tampering, provider errors, rate limiting, account isolation, verified-email invitations and persistent workspace (mock Firebase and SQLite D1 adapter).');
}finally{sql.close();db.close();rmSync(dir,{recursive:true,force:true})}
