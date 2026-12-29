import assert from 'node:assert/strict';
import {localDB} from './db-test-adapter.mjs';
import worker from '../worker/index.js';
const env={DB:localDB()};
const req=(method,user,body)=>worker.fetch(new Request('https://site.test/api/workspace',{method,headers:user?{'oai-authenticated-user-id':user,'oai-authenticated-user-full-name':'Test User','content-type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})}),env)
let r=await req('GET');assert.equal(r.status,401);
r=await req('GET','a');assert.equal((await r.json()).version,0);
const data={name:'Workspace',profile:'',theme:'light',projects:[{id:'p',name:'Project',description:'',color:'#158c80',archived:false}],members:[{id:'m',name:'You',role:'Owner'}],tasks:[{id:'t',title:'Task',description:'',project:'p',status:'todo',priority:'high',due:'2026-12-28',assignee:'m',archived:false,comments:[],checklist:[]}],activity:[]};
r=await req('PUT','a',{version:0,data});assert.equal(r.status,200);assert.equal((await r.json()).version,1);
r=await req('GET','b');assert.equal((await r.json()).data,null);
data.tasks[0].status='done';r=await req('PUT','a',{version:1,data});assert.equal(r.status,200);
r=await req('PUT','a',{version:1,data});assert.equal(r.status,409);
r=await req('GET','a');assert.equal((await r.json()).data.tasks[0].status,'done');
data.tasks[0].project='not-real';r=await req('PUT','a',{version:2,data});assert.equal(r.status,400);
r=await worker.fetch(new Request('https://site.test/'),env);assert.equal(r.status,200);assert.ok((await r.text()).includes('SmartFlow'));
console.log('PASS: authentication, durable insert/read/update, cross-user isolation, optimistic conflict, validation, HTML response');
