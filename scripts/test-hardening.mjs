import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {localDB} from './db-test-adapter.mjs';
import worker from '../worker/index.js';
const db=localDB(),env={DB:db},root='https://site.test';
async function request(method,path,body,opts={}){
 const headers={'oai-authenticated-user-id':opts.user||'owner','oai-authenticated-user-email':opts.email||'owner@example.test','oai-authenticated-user-full-name':'Owner','content-type':'application/json',...opts.headers};
 const r=await worker.fetch(new Request(root+path,{method,headers,...(body!==undefined?{body:opts.raw?body:JSON.stringify(body),...(body instanceof ReadableStream?{duplex:'half'}:{})}:{})}),env);
 return r;
}
async function check(status,...args){const r=await request(...args);assert.equal(r.status,status,await r.clone().text());return r.json()}
const page=await request('GET','/'),html=await page.text(),script=html.match(/<script>([\s\S]*)<\/script>/)[1];
const csp=page.headers.get('content-security-policy');
assert.ok(csp.includes("script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));assert.ok(csp.includes("script-src-attr 'none'"));
assert.equal(page.headers.get('x-content-type-options'),'nosniff');
assert.ok(page.headers.get('permissions-policy').includes('camera=()'));
assert.equal(page.headers.get('cache-control'),'no-store');
for(const p of ['/api/workspace','/api/teams','/api/notifications']){
 await check(403,p.endsWith('workspace')?'PUT':'POST',p,{}, {headers:{origin:'https://other.test'}});
 await check(403,p.endsWith('workspace')?'PUT':'POST',p,{}, {headers:{'sec-fetch-site':'cross-site'}});
 await check(415,p.endsWith('workspace')?'PUT':'POST',p,'{}',{raw:true,headers:{'content-type':'text/plain'}});
 await check(400,p.endsWith('workspace')?'PUT':'POST',p,'{bad',{raw:true});
 await check(400,p.endsWith('workspace')?'PUT':'POST',p,[]);
}
await check(413,'PUT','/api/workspace','x',{raw:true,headers:{'content-length':'1000001'}});
const stream=new ReadableStream({start(c){const chunk=new TextEncoder().encode('😀'.repeat(150000));c.enqueue(chunk);c.enqueue(chunk);c.close()}});
await check(413,'PUT','/api/workspace',stream,{raw:true});
await check(413,'POST','/api/teams',{name:'x'.repeat(12001)});
await check(413,'POST','/api/notifications',{ids:['x'.repeat(50001)]});
await check(200,'GET','/api/workspace');
const data={name:'Unicode ‧ பாதுகாப்பு',profile:'',theme:'light',projects:[],members:[{id:'m',name:'You',role:'Owner'}],tasks:[],activity:[]};
await check(200,'PUT','/api/workspace',{version:0,data});
assert.equal((await check(200,'GET','/api/workspace')).data.name,data.name);
const first=await check(201,'POST','/api/teams',{name:'Capacity test'}),p='/api/teams/'+first.id;
for(let i=1;i<50;i++)await db.prepare('INSERT INTO workspace_members(workspace_id,user_id,roster_id,name,role) VALUES(?,?,?,?,?)').bind(await (async()=>{const wid='test-'+i;await db.prepare('INSERT INTO shared_workspaces(id,data,version,updated_at) VALUES(?,?,1,?)').bind(wid,JSON.stringify(data),'2026-01-01').run();return wid})(),'owner','m-'+i,'Owner','Owner').run();
await check(409,'POST','/api/teams',{name:'Above limit'});
assert.equal((await check(200,'GET','/api/teams')).teams.length,50);
const invite=await check(201,'POST',p+'/invites',{email:'new@example.test',role:'Member'});
for(let i=1;i<100;i++)await db.prepare('INSERT INTO workspace_members(workspace_id,user_id,roster_id,name,role) VALUES(?,?,?,?,?)').bind(first.id,'member-'+i,'roster-'+i,'Member','Member').run();
await check(409,'POST','/api/teams/join',{code:invite.code},{user:'new',email:'new@example.test'});
await db.prepare('DELETE FROM workspace_members WHERE workspace_id=? AND user_id=?').bind(first.id,'member-99').run();
await check(200,'POST','/api/teams/join',{code:invite.code},{user:'new',email:'new@example.test'});
for(let i=0;i<100;i++)await db.prepare('INSERT INTO workspace_invites(digest,workspace_id,email,role,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind('test-invite-'+i,first.id,'invite'+i+'@example.test','Member',Date.now(),Date.now()+86400000).run();
await check(409,'POST',p+'/invites',{email:'another@example.test',role:'Member'});
console.log('PASS: CSP hash, secure response headers, origin checks, strict JSON, streamed UTF-8 byte limits, workspace and roster limits, invite capacity and non-consumption at capacity.');
