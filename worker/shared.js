// Shared workspaces are separate from the original personal workspace table.
// Platform identity is trusted only on the Sites deployment.
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const emailAddress=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const digest=async code=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))),x=>x.toString(16).padStart(2,'0')).join('');
const getMember=(db,w,u)=>db.prepare('SELECT roster_id,name,role FROM workspace_members WHERE workspace_id=? AND user_id=?').bind(w,u).first();
const getRoster=async(db,w)=>(await db.prepare('SELECT roster_id AS id,name,role FROM workspace_members WHERE workspace_id=? ORDER BY roster_id').bind(w).all()).results;
const getShared=(db,w)=>db.prepare('SELECT data,version FROM shared_workspaces WHERE id=?').bind(w).first();
function logShared(data,text){data.activity.unshift({id:crypto.randomUUID(),text:text.slice(0,250),at:new Date().toISOString()});data.activity=data.activity.slice(0,150)}
function memberChange(old,next,member){
 if(!equal(old.projects,next.projects)||!equal(old.members,next.members)||old.name!==next.name||old.profile!==next.profile||old.theme!==next.theme||old.tasks.length!==next.tasks.length)return null;
 let updates=0,description='';
 for(let i=0;i<old.tasks.length;i++){
  const a=old.tasks[i],b=next.tasks[i];if(equal(a,b))continue;updates++;
  if(updates>1||a.id!==b.id||a.archived||old.projects.find(p=>p.id===a.project)?.archived)return null;
  const projectKeys=['id','title','description','project','priority','due','assignee','archived'];
  if(projectKeys.some(k=>!equal(a[k],b[k])))return null;
  if(!equal(a.comments,b.comments)){
   if(!equal(a.checklist,b.checklist)||a.status!==b.status||b.comments.length!==a.comments.length+1||!equal(a.comments,b.comments.slice(0,-1)))return null;
   const comment=b.comments.at(-1);comment.author=member.name;comment.at=new Date().toISOString();description='Commented on '+a.title;
  }else{
   if(a.assignee!==member.roster_id)return null;
   if(a.status!==b.status){
    const allowed={todo:['active'],active:['todo','review'],review:['active'],done:[]};
    if(!allowed[a.status]?.includes(b.status)||!equal(a.checklist,b.checklist))return null;
    description='Updated status of '+a.title;
   }else{
    if(a.checklist.length!==b.checklist.length||!a.checklist.every((c,i)=>c.id===b.checklist[i].id&&c.text===b.checklist[i].text))return null;
    description='Updated checklist on '+a.title;
   }
  }
 }
 if(updates!==1)return null;
 next.activity=old.activity;logShared(next,member.name+': '+description);return next;
}
async function sharedRequest(request,env,url,user){
 const db=env.DB,method=request.method,path=url.pathname;
 if(!['GET','POST','PUT','DELETE'].includes(method))return json({error:'Method not allowed'},405);
 let body={};if(method!=='GET'){const parsed=await readJSON(request,method==='PUT'?MAX_WORKSPACE_BYTES:12000);if(parsed.error)return parsed.error;body=parsed.body}
 if(path==='/api/teams'&&method==='GET'){
  const rows=(await db.prepare("SELECT w.id,json_extract(w.data,'$.name') AS name,m.role FROM shared_workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.updated_at DESC").bind(user.id).all()).results;
  return json({teams:rows.map(r=>({id:r.id,name:r.name,role:r.role}))})
 }
 if(path==='/api/teams'&&method==='POST'){
  if(!string(body.name,80,1))return json({error:'Enter a workspace name'},400);
  const wid=crypto.randomUUID(),rosterId=crypto.randomUUID(),now=new Date().toISOString(),data={name:body.name.trim(),profile:'',theme:'light',projects:[],tasks:[],members:[{id:rosterId,name:user.name,role:'Owner'}],activity:[]};
  logShared(data,user.name+' created this workspace.');
  const result=await db.batch([db.prepare('INSERT INTO shared_workspaces(id,data,version,updated_at) SELECT ?,?,1,? WHERE (SELECT COUNT(*) FROM workspace_members WHERE user_id=?)<50').bind(wid,JSON.stringify(data),now,user.id),db.prepare('INSERT INTO workspace_members(workspace_id,user_id,roster_id,name,role) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM shared_workspaces WHERE id=?)').bind(wid,user.id,rosterId,user.name,'Owner',wid)]);
  if(result[0].meta.changes!==1)return json({error:'You can belong to at most 50 team workspaces'},409);
  return json({id:wid},201)
 }
 if(path==='/api/teams/join'&&method==='POST'){
  if(!string(body.code,80,20)||!emailAddress(user.email))return json({error:'A valid invitation and signed-in email are required'},400);
  const code=body.code.trim().toLowerCase(),hash=await digest(code),now=Date.now();
  const invite=await db.prepare('SELECT workspace_id,role FROM workspace_invites WHERE digest=? AND email=? AND expires_at>? AND consumed_at IS NULL AND revoked_at IS NULL').bind(hash,user.email,now).first();
  if(!invite)return json({error:'Invitation is invalid, expired, used, or belongs to a different email'},404);
  const wid=invite.workspace_id,rosterId=crypto.randomUUID();
  if(await getMember(db,wid,user.id))return json({error:'You are already a member of this workspace'},409);
  const result=await db.batch([
   db.prepare('INSERT INTO workspace_members(workspace_id,user_id,roster_id,name,role) SELECT workspace_id,?,?,?,role FROM workspace_invites WHERE digest=? AND email=? AND expires_at>? AND consumed_at IS NULL AND revoked_at IS NULL AND (SELECT COUNT(*) FROM workspace_members WHERE user_id=?)<50 AND (SELECT COUNT(*) FROM workspace_members WHERE workspace_id=workspace_invites.workspace_id)<100 ON CONFLICT(workspace_id,user_id) DO NOTHING').bind(user.id,rosterId,user.name,hash,user.email,now,user.id),
   db.prepare('UPDATE workspace_invites SET consumed_at=? WHERE digest=? AND EXISTS(SELECT 1 FROM workspace_members WHERE roster_id=? AND user_id=?)').bind(now,hash,rosterId,user.id),
   db.prepare('UPDATE shared_workspaces SET version=version+1,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM workspace_members WHERE roster_id=? AND user_id=?)').bind(new Date().toISOString(),wid,rosterId,user.id)
  ]);
  if(result[0].meta.changes!==1)return json({error:'Invitation unavailable or workspace membership limit reached'},409);
  return json({id:wid})
 }
 const match=path.match(/^\/api\/teams\/([a-zA-Z0-9_-]+)(?:\/(invites|remove|role))?$/);if(!match)return json({error:'Not found'},404);
 const [,wid,action]=match;const member=await getMember(db,wid,user.id);
 if(!member)return json({error:'Workspace unavailable'},404);
 const row=await getShared(db,wid);if(!row)return json({error:'Workspace unavailable'},404);
 const roster=await getRoster(db,wid);const current=JSON.parse(row.data);current.members=roster;
 if(!action&&method==='GET')return json({data:current,version:row.version,user:{name:user.name},role:member.role,memberId:member.roster_id});
 if(!action&&method==='PUT'){
  if(body.version!==row.version)return json({error:'Workspace changed; refresh and try again'},409);
  if(!valid(body.data)||!equal(body.data.members,roster))return json({error:'Invalid workspace or membership change'},400);
  let next=body.data;
  if(member.role==='Member'){next=memberChange(current,next,member);if(!next)return json({error:'Members may comment or update their assigned work before review'},403)}
  else{
   // Signed-in owner/admin can manage work, not membership through data edits.
   // Keep an authoritative history for successful workspace edits.
   if(!normalizeManagerComments(current,next,member))return json({error:'Existing comments cannot be rewritten'},400);
   next.activity=current.activity;logShared(next,member.name+' updated the workspace.');
  }
  const saved=await saveSharedWithAlerts(db,wid,row,member,user,current,next);
  if(saved==='limit')return json({error:'Too many notification events in one update; split the changes into smaller updates'},413);
  if(!saved)return json({error:'Workspace changed or access was revoked'},409);
  return json({version:row.version+1,data:next})
 }
 if(action==='invites'){
  if(member.role==='Member')return json({error:'Only workspace managers can manage invitations'},403);
  if(method==='GET'){
   const rows=(await db.prepare('SELECT digest,email,role,created_at,expires_at,consumed_at,revoked_at FROM workspace_invites WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100').bind(wid).all()).results;
   return json({invites:rows})
  }
  if(method==='POST'){
   const email=typeof body.email==='string'?body.email.trim().toLowerCase():'',role=body.role;
   if(!emailAddress(email)||!['Member','Admin'].includes(role)||(member.role==='Admin'&&role==='Admin'))return json({error:'Invalid email or invitation role'},400);
   const code=crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'').slice(0,16);
   const hash=await digest(code),now=Date.now(),expiry=now+86400000;
   const result=await db.prepare('INSERT INTO workspace_invites(digest,workspace_id,email,role,created_at,expires_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role=?) AND (SELECT COUNT(*) FROM workspace_invites WHERE workspace_id=? AND expires_at>? AND consumed_at IS NULL AND revoked_at IS NULL)<100').bind(hash,wid,email,role,now,expiry,wid,user.id,member.role,wid,now).run();
   if(result.meta.changes!==1)return json({error:'Access changed or 100 pending invitation limit reached'},409);
   return json({code,email,role,expires_at:expiry},201)
  }
  if(method==='DELETE'){
   if(!string(body.digest,64,64))return json({error:'Invalid invitation'},400);
   const result=await db.prepare('UPDATE workspace_invites SET revoked_at=? WHERE workspace_id=? AND digest=? AND consumed_at IS NULL AND revoked_at IS NULL AND (role=? OR ?=?) AND EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role=?)').bind(Date.now(),wid,body.digest,'Member',member.role,'Owner',wid,user.id,member.role).run();
   return result.meta.changes===1?json({ok:true}):json({error:'Invitation unavailable'},404)
  }
 }
 if(['remove','role'].includes(action)&&method==='POST'){
  if(member.role!=='Owner')return json({error:'Only the owner manages membership'},403);
  const target=roster.find(m=>m.id===body.memberId);
  if(!target||target.role==='Owner')return json({error:'Member unavailable'},404);
  if(action==='role'&&!['Admin','Member'].includes(body.role))return json({error:'Invalid role'},400);
  if(action==='remove'){current.members=roster.filter(m=>m.id!==target.id);for(const t of current.tasks)if(t.assignee===target.id)t.assignee='';logShared(current,member.name+' removed '+target.name)}
  else{current.members=roster.map(m=>m.id===target.id?{...m,role:body.role}:m);logShared(current,member.name+' changed '+target.name+' to '+body.role)}
  const stamp=new Date().toISOString()+'#'+crypto.randomUUID();
  const update=db.prepare('UPDATE shared_workspaces SET data=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role=\'Owner\')').bind(JSON.stringify(current),stamp,wid,row.version,wid,user.id);
  const membership=action==='remove'?db.prepare('DELETE FROM workspace_members WHERE workspace_id=? AND roster_id=? AND role<>\'Owner\' AND EXISTS(SELECT 1 FROM shared_workspaces WHERE id=? AND updated_at=?)').bind(wid,target.id,wid,stamp):db.prepare('UPDATE workspace_members SET role=? WHERE workspace_id=? AND roster_id=? AND role<>\'Owner\' AND EXISTS(SELECT 1 FROM shared_workspaces WHERE id=? AND updated_at=?)').bind(body.role,wid,target.id,wid,stamp);
  const result=await db.batch([update,membership]);if(result[0].meta.changes!==1)return json({error:'Workspace changed; retry'},409);
  return json({ok:true})
 }
 return json({error:'Method not allowed'},405)
}
