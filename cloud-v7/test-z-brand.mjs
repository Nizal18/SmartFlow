import assert from 'node:assert/strict';
import {authPage} from './auth-pages.js';
import {createWorker} from './index.js';
import core from '../worker/index.js';
const env={DB:{},FIREBASE_PROJECT_ID:'mock',FIREBASE_WEB_API_KEY:'mock',NEXFLOW_SESSION_KEY:'a'.repeat(64),NEXFLOW_LOCAL:'0'};
const app=createWorker(async()=>{throw Error('favicon and login must not contact Firebase')});
for(const mode of ['login','register','forgot','verify','logout']){
 const s=authPage(mode);
 assert.match(s,/<link rel="icon" type="image\/png" href="data:image\/png;base64,/);
 assert.match(s,/<span class="logo"[^>]*><img src="data:image\/png;base64,/);
 assert.match(s,/Developed by.*Mohamed Nizal/);
}
const r=await app.fetch(new Request('https://example.test/favicon.ico'),env);
assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');
const b=new Uint8Array(await r.arrayBuffer());
assert.deepEqual(Array.from(b.slice(0,8)),[137,80,78,71,13,10,26,10]);
assert.equal(new DataView(b.buffer).getUint32(16),64);
const h=await app.fetch(new Request('https://example.test/login'),env);
assert.match(h.headers.get('content-security-policy'),/img-src 'self' data:/);
assert.match(h.headers.get('content-security-policy'),/script-src 'none'/);
const dash=await (await core.fetch(new Request('https://example.test/'),{})).text();
assert.match(dash,/<link rel="icon" type="image\/png" href="data:image\/png;base64,/);
assert.match(dash,/<div class="logo"[^>]*><img src="data:image\/png;base64,/);
assert.match(dash,/Developed by.*Mohamed Nizal/);
console.log('PASS: dashboard and all auth pages use Z artwork, favicon response valid PNG, CSP maintained and developer credit preserved.');
