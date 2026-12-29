// Capture alerts from authorized workspace mutations. Never trust a client-supplied recipient.
function taskEvents(current,next,roster,actor){
 const old=new Map(current.tasks.map(t=>[t.id,t])),members=new Set(roster.map(m=>m.id)),managers=roster.filter(m=>m.role==='Owner'||m.role==='Admin').map(m=>m.id),results=[];
 const at=new Date().toISOString();
 const add=(recipients,t,kind,title,detail)=>{
  for(const recipient of new Set(recipients)){
   if(!members.has(recipient)||recipient===actor.roster_id)continue;
   if(results.length>=1001)break;
   results.push({id:crypto.randomUUID(),recipient,task:t.id,kind,title,message:detail,at})
  }
 };
 for(const t of next.tasks){
  if(t.archived||next.projects.find(p=>p.id===t.project)?.archived)continue;
  const prev=old.get(t.id);
  if(t.assignee&&prev?.assignee!==t.assignee)add([t.assignee],t,'assignment','Task assigned',actor.name+' assigned you “'+t.title+'”.');
  if(t.status==='review'&&prev?.status!=='review')add(managers,t,'review','Ready for review',actor.name+' submitted “'+t.title+'” for review.');
  if(t.status==='done'&&prev?.status!=='done'&&t.assignee)add([t.assignee],t,'approved','Task completed',actor.name+' marked “'+t.title+'” as done.');
  if(prev&&['review','done'].includes(prev.status)&&t.status==='active'&&t.assignee)add([t.assignee],t,'returned','Task returned',actor.name+' returned “'+t.title+'” to In progress.');
  if(prev&&t.due&&prev.due!==t.due&&t.assignee)add([t.assignee],t,'deadline','Deadline updated','The deadline for “'+t.title+'” is now '+t.due+'.');
  if(prev&&t.comments.length>prev.comments.length)add([t.assignee,...managers],t,'comment','New comment',actor.name+' commented on “'+t.title+'”.');
 }
 return results;
}
function normalizeManagerComments(current,next,actor){
 const old=new Map(current.tasks.map(t=>[t.id,t]));
 for(const t of next.tasks){
  const prior=old.get(t.id)?.comments||[];
  // Comment history cannot be rewritten. New entries get a verified author.
  if(t.comments.length<prior.length||!equal(prior,t.comments.slice(0,prior.length)))return false;
  for(const c of t.comments.slice(prior.length)){c.author=actor.name;c.at=new Date().toISOString()}
 }
 return true;
}
async function saveSharedWithAlerts(db,wid,row,member,user,current,next){
 const stamp=new Date().toISOString()+'#'+crypto.randomUUID();
 const events=taskEvents(current,next,current.members,member);
 if(events.length>1000||new TextEncoder().encode(JSON.stringify(events)).byteLength>MAX_WORKSPACE_BYTES)return 'limit';
 const statements=[
  db.prepare('UPDATE shared_workspaces SET data=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role=?)').bind(JSON.stringify(next),stamp,wid,row.version,wid,user.id,member.role)
 ];
 if(events.length)statements.push(db.prepare("INSERT INTO notification_events(id,workspace_id,recipient_roster_id,task_id,kind,title,message,created_at) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.recipient'),json_extract(value,'$.task'),json_extract(value,'$.kind'),json_extract(value,'$.title'),json_extract(value,'$.message'),json_extract(value,'$.at') FROM json_each(?) WHERE EXISTS(SELECT 1 FROM shared_workspaces WHERE id=? AND updated_at=?)").bind(wid,JSON.stringify(events),wid,stamp));
 const result=await db.batch(statements);return result[0].meta.changes===1;
}
function reminderList(data,wid,assignee,today){
 const cutoff=new Date(today+'T00:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()+2);const soon=cutoff.toISOString().slice(0,10);
 const projects=new Map(data.projects.filter(p=>!p.archived).map(p=>[p.id,p.name]));
 return data.tasks.filter(t=>!t.archived&&t.status!=='done'&&projects.has(t.project)&&t.due&&t.due<=soon&&(wid===''||t.assignee===assignee)).map(t=>{
  const kind=t.due<today?'overdue':t.due===today?'today':'upcoming';
  // A read reminder stays read until its due date or urgency category changes.
  return {id:'r:'+wid+':'+t.id+':'+t.due+':'+kind,workspace_id:wid,workspace_name:data.name,task_id:t.id,kind,title:kind==='overdue'?'Task overdue':kind==='today'?'Due today':'Deadline approaching',message:'“'+t.title+'” · '+projects.get(t.project)+' · '+t.due,due:t.due,created_at:null}
 })
}
function clientDay(url){
 const supplied=url.searchParams.get('today'),now=new Date(),utc=now.toISOString().slice(0,10);
 if(supplied&&validDate(supplied)&&Math.abs(Date.parse(supplied)-Date.parse(utc))<=86400000)return supplied;
 return utc;
}
async function getNotifications(db,user,today){
 // A removed member no longer receives any previous or future alerts for that team.
 const events=(await db.prepare("SELECT n.*,json_extract(w.data,'$.name') AS workspace_name FROM notification_events n JOIN workspace_members m ON m.workspace_id=n.workspace_id AND m.roster_id=n.recipient_roster_id JOIN shared_workspaces w ON w.id=n.workspace_id WHERE m.user_id=? ORDER BY n.created_at DESC LIMIT 100").bind(user.id).all()).results.map(e=>({id:'e:'+e.id,workspace_id:e.workspace_id,workspace_name:e.workspace_name,task_id:e.task_id,kind:e.kind,title:e.title,message:e.message,created_at:e.created_at}));
 const personal=await db.prepare('SELECT data FROM workspace_state WHERE user_id=?').bind(user.id).first();
 const cutoff=new Date(today+'T00:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()+2);const soon=cutoff.toISOString().slice(0,10);
 // Only return relevant task summaries, not up to 50 full workspace documents.
 const rows=(await db.prepare(`SELECT w.id AS workspace_id,json_extract(w.data,'$.name') AS workspace_name,
 json_extract(t.value,'$.id') AS task_id,json_extract(t.value,'$.title') AS title,json_extract(t.value,'$.due') AS due,json_extract(p.value,'$.name') AS project_name
 FROM workspace_members m JOIN shared_workspaces w ON m.workspace_id=w.id
 JOIN json_each(w.data,'$.tasks') t
 JOIN json_each(w.data,'$.projects') p ON json_extract(p.value,'$.id')=json_extract(t.value,'$.project')
 WHERE m.user_id=? AND json_extract(t.value,'$.assignee')=m.roster_id
 AND json_extract(t.value,'$.archived')=0 AND json_extract(p.value,'$.archived')=0 AND json_extract(t.value,'$.status')<>'done'
 AND json_extract(t.value,'$.due') BETWEEN '0000-01-01' AND ?
 ORDER BY due,workspace_id,task_id LIMIT 81`).bind(user.id,soon).all()).results;
 let reminders=personal?reminderList(JSON.parse(personal.data),'','',today):[];
 for(const t of rows){const kind=t.due<today?'overdue':t.due===today?'today':'upcoming';
  reminders.push({id:'r:'+t.workspace_id+':'+t.task_id+':'+t.due+':'+kind,workspace_id:t.workspace_id,workspace_name:t.workspace_name,task_id:t.task_id,kind,title:kind==='overdue'?'Task overdue':kind==='today'?'Due today':'Deadline approaching',message:'“'+t.title+'” · '+t.project_name+' · '+t.due,due:t.due,created_at:null});
 }
 reminders.sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
 const items=[...reminders.slice(0,80),...events];
 if(items.length){
  const reads=(await db.prepare('SELECT notification_key,read_at FROM notification_reads WHERE user_id=? AND notification_key IN (SELECT value FROM json_each(?))').bind(user.id,JSON.stringify(items.map(i=>i.id))).all()).results;
  const readMap=new Map(reads.map(r=>[r.notification_key,r.read_at]));for(const i of items)i.read_at=readMap.get(i.id)||null;
 }
 return {items,unread:items.filter(i=>!i.read_at).length,limited:reminders.length>80||events.length===100};
}
async function notificationRequest(request,env,url,user){
 const db=env.DB,today=clientDay(url);
 if(request.method==='GET')return json(await getNotifications(db,user,today));
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const parsed=await readJSON(request,50000);if(parsed.error)return parsed.error;const body=parsed.body;
 if(!body||!Array.isArray(body.ids)||body.ids.length>180||!body.ids.every(x=>string(x,250,1)))return json({error:'Invalid notification selection'},400);
 // Verify receipt IDs against the currently accessible inbox, not arbitrary user input.
 const visible=await getNotifications(db,user,today),allowed=new Set(visible.items.map(x=>x.id)),ids=[...new Set(body.ids)].filter(x=>allowed.has(x));
 if(ids.length!==new Set(body.ids).size)return json({error:'One or more notifications are unavailable; refresh the inbox'},409);
 if(ids.length)await db.prepare('INSERT INTO notification_reads(user_id,notification_key,read_at) SELECT ?,value,? FROM json_each(?) WHERE 1 ON CONFLICT(user_id,notification_key) DO NOTHING').bind(user.id,new Date().toISOString(),JSON.stringify(ids)).run();
 return json(await getNotifications(db,user,today));
}
