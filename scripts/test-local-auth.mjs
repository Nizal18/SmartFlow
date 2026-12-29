import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createLocalAuthServer} from './local-auth.mjs';
const dir=mkdtempSync(join(tmpdir(),'nexflow-v5-test-')), dbPath=join(dir,'test.sqlite');
let runtime,base;
async function start(){
 runtime=createLocalAuthServer(dbPath);await new Promise((resolve,reject)=>{runtime.server.once('error',reject);runtime.server.listen(0,'127.0.0.1',resolve)});
 base='http://127.0.0.1:'+runtime.server.address().port;
}
async function stop(){if(runtime){const active=runtime;runtime=null;await new Promise(r=>active.server.close(r));active.closeDB()}}
const password='Test-only! passphrase 483';
async function req(path,{method='GET',cookie,form,data,headers={}}={}){
 return fetch(base+path,{method,redirect:'manual',headers:{...(method!=='GET'?{Origin:base}:{}),...(cookie?{Cookie:cookie}:{}),...(form?{'Content-Type':'application/x-www-form-urlencoded'}:data?{'Content-Type':'application/json'}:{}),...headers},...(form?{body:new URLSearchParams(form)}:data?{body:JSON.stringify(data)}:{})});
}
async function expect(status,path,options){const r=await req(path,options);assert.equal(r.status,status,await r.clone().text());return r}
function cookie(r){const raw=r.headers.get('set-cookie');assert.match(raw,/HttpOnly/);assert.match(raw,/SameSite=Strict/);return raw.split(';')[0]}
async function register(name,email){return cookie(await expect(303,'/auth/register',{method:'POST',form:{name,email,password,confirm:password}}))}
try{
 await start();
 const anon=await expect(303,'/');assert.equal(anon.headers.get('location'),'/login');
 const page=await expect(200,'/register');assert.match(await page.text(),/Create your account/);assert.match(page.headers.get('content-security-policy'),/script-src 'none'/);
 await expect(401,'/api/workspace',{headers:{'oai-authenticated-user-id':'local-owner'}});
 await expect(403,'/auth/register',{method:'POST',form:{name:'Bad',email:'bad@example.test',password,confirm:password},headers:{Origin:'http://127.0.0.1:9999'}});
 await expect(400,'/auth/register',{method:'POST',form:{name:'Bad',email:'bad@example.test',password:'short',confirm:'short'}});
 const owner=await register('NexFlow Owner','owner@example.test'),member=await register('NexFlow Member','member@example.test');
 await expect(409,'/auth/register',{method:'POST',form:{name:'Duplicate',email:'OWNER@example.test',password,confirm:password}});
 await expect(401,'/auth/login',{method:'POST',form:{email:'owner@example.test',password:'invalid password 22'}});
 const app=await expect(200,'/',{cookie:owner});assert.match(await app.text(),/SmartFlow/);
 const a=await (await expect(200,'/api/workspace',{cookie:owner})).json();assert.equal(a.user.name,'NexFlow Owner');assert.equal(a.data.projects.length,0);
 a.data.name='Private owner';
 await expect(200,'/api/workspace',{method:'PUT',cookie:owner,data:{version:a.version,data:a.data}});
 await expect(403,'/api/workspace',{method:'PUT',cookie:owner,data:a,headers:{Origin:'http://127.0.0.1:1111'}});
 const m=await (await expect(200,'/api/workspace',{cookie:member,headers:{'oai-authenticated-user-id':'local-owner','oai-authenticated-user-full-name':'Forged'}})).json();
 assert.equal(m.user.name,'NexFlow Member');assert.equal(m.data.name,'Personal workspace');
 const team=await (await expect(201,'/api/teams',{method:'POST',cookie:owner,data:{name:'Auth team'}})).json(),path='/api/teams/'+team.id;
 await expect(404,path,{cookie:member});
 const invite=await (await expect(201,path+'/invites',{method:'POST',cookie:owner,data:{email:'member@example.test',role:'Member'}})).json();
 await expect(200,'/api/teams/join',{method:'POST',cookie:member,data:{code:invite.code}});
 assert.equal((await (await expect(200,path,{cookie:member})).json()).role,'Member');
 // Verify password and session secrets are not in plaintext.
 const db=new DatabaseSync(dbPath);
 const record=db.prepare('SELECT password_hash,salt FROM local_auth_users WHERE email=?').get('owner@example.test');
 assert.equal(record.password_hash.length,128);assert.equal(record.salt.length,32);assert.notEqual(record.password_hash,password);
 assert.ok(!db.prepare('SELECT token_hash FROM local_auth_sessions').all().some(x=>owner.includes(x.token_hash)));
 db.close();
 await stop();await start();
 assert.equal((await (await expect(200,'/api/workspace',{cookie:owner})).json()).data.name,'Private owner');
 const login=cookie(await expect(303,'/auth/login',{method:'POST',form:{email:'owner@example.test',password}}));
 assert.notEqual(login,owner);
 await expect(200,'/signout-with-chatgpt?return_to=%2F',{cookie:login});
 await expect(403,'/auth/logout',{method:'POST',cookie:login,headers:{Origin:'https://example.test'}});
 const logout=await expect(303,'/auth/logout',{method:'POST',cookie:login});assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
 await expect(401,'/api/workspace',{cookie:login});
 const expired=new DatabaseSync(dbPath);expired.prepare('UPDATE local_auth_sessions SET expires_at=0').run();expired.close();
 await expect(401,'/api/workspace',{cookie:owner});
 console.log('PASS: real local registration/login, password hashing, duplicate rejection, session cookies, sign-out revocation, expiration, origin checks, spoofed identity protection, fresh workspace, team invitation, persistence and account isolation.');
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
