const secureHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','permissions-policy':'camera=(), microphone=(), geolocation=(), payment=()'};
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{...secureHeaders,'content-type':'application/json; charset=utf-8'}});
const MAX_WORKSPACE_BYTES=1000000;
async function readJSON(request,max=MAX_WORKSPACE_BYTES){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return {error:json({error:'Content-Type must be application/json'},415)};
 const length=Number(request.headers.get('content-length'));if(length>max)return {error:json({error:'Payload too large'},413)};
 if(!request.body)return {error:json({error:'JSON body required'},400)};
 const reader=request.body.getReader();let size=0;const decoder=new TextDecoder('utf-8',{fatal:true}),chunks=[];
 try{
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return {error:json({error:'Payload too large'},413)}}chunks.push(decoder.decode(value,{stream:true}))}
  chunks.push(decoder.decode());const body=JSON.parse(chunks.join(''));
  if(!body||typeof body!=='object'||Array.isArray(body))return {error:json({error:'Invalid JSON object'},400)};
  return {body};
 }catch{return {error:json({error:'Invalid JSON'},400)}}finally{reader.releaseLock()}
}
const string=(x,max,min=0)=>typeof x==='string'&&x.length<=max&&x.trim().length>=min;
const list=(x,max)=>Array.isArray(x)&&x.length<=max;
const key=x=>string(x,80,1)&&/^[a-zA-Z0-9_-]+$/.test(x);
const unique=xs=>new Set(xs.map(x=>x.id)).size===xs.length;
const validDate=x=>x===''||typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const validDateTime=x=>string(x,40,1)&&!isNaN(Date.parse(x));
function valid(d){
 if(!d||!string(d.name,80,1)||!string(d.profile,80)||!['light','dark'].includes(d.theme)||!list(d.projects,100)||!list(d.members,100)||!list(d.tasks,1000)||!list(d.activity,150))return false;
 if(!d.projects.every(p=>p&&key(p.id)&&string(p.name,80,1)&&string(p.description,2000)&&['#158c80','#6b78c8','#ca8d39','#b46e9c','#5286d0'].includes(p.color)&&typeof p.archived==='boolean')||!unique(d.projects))return false;
 if(!d.members.every(m=>m&&key(m.id)&&string(m.name,80,1)&&['Owner','Admin','Member'].includes(m.role))||!unique(d.members)||d.members.filter(m=>m.role==='Owner').length!==1)return false;
 const projects=new Set(d.projects.map(p=>p.id)), members=new Set(d.members.map(m=>m.id));
 if(!d.tasks.every(t=>t&&key(t.id)&&projects.has(t.project)&&string(t.title,120,1)&&string(t.description,2000)&&['todo','active','review','done'].includes(t.status)&&['low','medium','high'].includes(t.priority)&&validDate(t.due)&&(t.assignee===''||members.has(t.assignee))&&typeof t.archived==='boolean'&&list(t.comments,200)&&t.comments.every(c=>c&&key(c.id)&&string(c.author,80,1)&&string(c.text,2000,1)&&validDateTime(c.at))&&unique(t.comments)&&list(t.checklist,100)&&t.checklist.every(c=>c&&key(c.id)&&string(c.text,200,1)&&typeof c.done==='boolean')&&unique(t.checklist))||!unique(d.tasks))return false;
 return d.activity.every(a=>a&&key(a.id)&&string(a.text,250,1)&&validDateTime(a.at))&&unique(d.activity)
}
function identity(request){const uid=request.headers.get('oai-authenticated-user-id');if(!uid)return null;let name=request.headers.get('oai-authenticated-user-full-name')||'';if(request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8'){try{name=decodeURIComponent(name)}catch{name=''}}return {id:uid,email:(request.headers.get('oai-authenticated-user-email')||'').trim().toLowerCase(),name:(name||request.headers.get('oai-authenticated-user-email')?.split('@')[0]||'SmartFlow user').slice(0,80)}}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname.startsWith('/api/')&&!['GET','HEAD'].includes(request.method)){
  const origin=request.headers.get('origin');
  if((origin&&origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Invalid origin'},403);
 }
 if(url.pathname==='/api/notifications'){
  const user=identity(request);if(!user)return json({error:'Authentication required'},401);
  try{return await notificationRequest(request,env,url,user)}catch(e){console.error('Notification operation failed',e?.message);return json({error:'Notification inbox unavailable'},503)}
 }
 if(url.pathname.startsWith('/api/teams')){
  const user=identity(request);if(!user)return json({error:'Authentication required'},401);
  try{return await sharedRequest(request,env,url,user)}catch(e){console.error('Shared operation failed',e?.message);return json({error:'Workspace storage unavailable'},503)}
 }
 if(url.pathname==='/api/workspace'){
  const user=identity(request); if(!user)return json({error:'Authentication required'},401);
  try{
   if(request.method==='GET'){
    const row=await env.DB.prepare('SELECT data, version FROM workspace_state WHERE user_id = ?').bind(user.id).first();
    return json({user:{name:user.name},data:row?JSON.parse(row.data):null,version:row?.version||0})
   }
   if(request.method==='PUT'){
    const parsed=await readJSON(request);if(parsed.error)return parsed.error;const body=parsed.body;
    if(!body||!Number.isSafeInteger(body.version)||body.version<0||!valid(body.data))return json({error:'Invalid workspace'},400);
    let result;
    if(body.version===0)result=await env.DB.prepare('INSERT INTO workspace_state (user_id,data,version,updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO NOTHING').bind(user.id,JSON.stringify(body.data),new Date().toISOString()).run();
    else result=await env.DB.prepare('UPDATE workspace_state SET data=?, version=version+1, updated_at=? WHERE user_id=? AND version=?').bind(JSON.stringify(body.data),new Date().toISOString(),user.id,body.version).run();
    if(result.meta.changes!==1)return json({error:'Version conflict'},409);
    return json({version:body.version+1})
   }
   return json({error:'Method not allowed'},405)
  }catch(e){console.error('Workspace operation failed',e?.message);return json({error:'Workspace storage unavailable'},503)}
 }
 if(url.pathname==='/health'&&request.method==='GET')return json({ok:true});
 if(url.pathname==='/'&&request.method==='GET')return new Response(HTML,{headers:{...secureHeaders,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'; script-src 'sha256-"+SCRIPT_HASH+"'; script-src-attr 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"}});
 return json({error:'Not found'},404)
}};
