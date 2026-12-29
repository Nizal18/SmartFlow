// LOCAL DEVELOPMENT ONLY. This server simulates identity intentionally.
// It must never be exposed to other devices or deployed to a public host.
import http from 'node:http';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {localDB} from './db-test-adapter.mjs';
import worker from '../worker/index.js';
const args=process.argv.slice(2);
const option=(flag,fallback)=>{const pos=args.indexOf(flag);return pos<0?fallback:args[pos+1]};
const port=Number(option('--port',5173)),account=option('--user','owner');
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose a port between 1024 and 65535.');
const users={owner:{id:'local-owner',email:'owner@example.test',name:'Local Owner'},member:{id:'local-member',email:'member@example.test',name:'Local Member'},other:{id:'local-other',email:'other@example.test',name:'Local Other'}};
if(!Object.hasOwn(users,account))throw Error('Local user must be owner, member or other.');
const folder=fileURLToPath(new URL('../.local-data/',import.meta.url));
const memory=args.includes('--memory');
if(!memory)mkdirSync(folder,{recursive:true});
const env={DB:localDB(memory?':memory:':folder+'nexflow.sqlite')};
const server=http.createServer(async(req,res)=>{
 try{
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)){res.writeHead(403);res.end('Local requests only');return}
  const headers=new Headers(req.headers);
  headers.set('oai-authenticated-user-id',users[account].id);
  headers.set('oai-authenticated-user-email',users[account].email);
  headers.set('oai-authenticated-user-full-name',users[account].name);
  headers.delete('oai-authenticated-user-full-name-encoding');
  const method=req.method||'GET';
  let size=0,chunks=[];
  for await(const c of req){size+=c.length;if(size>1_100_000){res.writeHead(413,{'content-type':'application/json'});res.end(JSON.stringify({error:'Payload too large'}));return}chunks.push(c)}
  const request=new Request('http://'+req.headers.host+req.url,{method,headers,...(['GET','HEAD'].includes(method)?{}:{body:Buffer.concat(chunks)})});
  const result=await worker.fetch(request,env);
  res.writeHead(result.status,Object.fromEntries(result.headers));
  res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){console.error('Local request failed:',e.message);if(!res.headersSent)res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'Local request failed'}))}
});
server.listen(port,'127.0.0.1',()=>console.log('NexFlow local-only: http://127.0.0.1:'+port+' | '+users[account].email+' | '+(memory?'temporary memory database':'persistent .local-data/nexflow.sqlite')));
function stop(){server.close(()=>{env.DB.close();process.exit(0)})}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
