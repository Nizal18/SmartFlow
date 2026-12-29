// In-app alerts are scoped to the authenticated user's personal and shared work.
let inbox={items:[],unread:0,limited:false},inboxFilter='all',inboxLoaded=false,inboxError='',inboxBusy=false,syncBusy=false,readBusy=false,inboxGeneration=0;
const notificationURL=()=>'/api/notifications?today='+encodeURIComponent(dateStr(new Date()));
const notifKinds={assignment:['tasks','Assignment'],review:['flag','Review'],approved:['check','Completed'],returned:['activity','Returned'],comment:['activity','Comment'],deadline:['calendar','Deadline'],overdue:['clock','Overdue'],today:['calendar','Due today'],upcoming:['clock','Upcoming']};
function bellState(){
 const bell=$('#inbox-open');if(!bell)return;
 bell.innerHTML=icon('bell')+(inbox.unread?'<span class="bell-count">'+(inbox.unread>99?'99+':inbox.unread)+'</span>':'');
 bell.setAttribute('aria-label','Notifications'+(inbox.unread?', '+inbox.unread+' unread':''));
 bell.title=inbox.unread?inbox.unread+' unread notifications':'Notifications';
}
function inboxPage(){
 const items=inbox.items.filter(n=>inboxFilter==='all'||inboxFilter==='unread'&&!n.read_at||inboxFilter==='deadlines'&&['deadline','overdue','today','upcoming'].includes(n.kind));
 const groups=[{title:'Due dates & reminders',items:items.filter(n=>n.id.startsWith('r:'))},{title:'Workspace updates',items:items.filter(n=>n.id.startsWith('e:'))}];
 return heading('Notifications','Keep up with your assignments, reviews, comments and deadlines.','<button class="secondary" data-act="refresh-notifications">'+icon('activity')+' Refresh</button>')+
 '<div class="toolbar notification-toolbar"><div class="tabs"><button data-inbox-filter="all" class="'+(inboxFilter==='all'?'active':'')+'">All</button><button data-inbox-filter="unread" class="'+(inboxFilter==='unread'?'active':'')+'">Unread '+(inbox.unread?'('+inbox.unread+')':'')+'</button><button data-inbox-filter="deadlines" class="'+(inboxFilter==='deadlines'?'active':'')+'">Deadlines</button></div><button class="secondary" data-act="read-all" '+(!inbox.unread?'disabled':'')+'>'+icon('check')+' Mark all read</button></div>'+
 (inboxError?'<div class="notice">'+esc(inboxError)+'</div>':'')+
 (!inboxLoaded&&!inboxError?'<div class="panel empty">Loading notifications…</div>':!items.length?'<div class="panel">'+empty('You’re all caught up','No notifications match this filter.')+'</div>':groups.filter(g=>g.items.length).map(g=>'<section class="panel notification-panel"><h2>'+g.title+'</h2><div class="notification-list">'+g.items.map(notificationRow).join('')+'</div></section>').join(''))+
 (inbox.limited?'<p class="muted">Showing the most urgent reminders and the 100 most recent workspace alerts.</p>':'');
}
function notificationRow(n){
 const type=notifKinds[n.kind]||['bell','Update'],time=n.created_at?new Date(n.created_at).toLocaleString():n.due;
 return '<article class="notification-row '+(!n.read_at?'unread':'')+'"><span class="notification-icon '+esc(n.kind)+'">'+icon(type[0])+'</span><button class="notification-body" data-open-notification="'+esc(n.id)+'"><div class="notification-title"><strong>'+esc(n.title)+'</strong>'+(!n.read_at?'<span class="unread-dot" aria-label="Unread"></span>':'')+'</div><p>'+esc(n.message)+'</p><small>'+esc(n.workspace_name)+' · '+esc(time||'')+'</small></button>'+(!n.read_at?'<button class="icon-btn notification-read" data-read-notification="'+esc(n.id)+'" aria-label="Mark '+esc(n.title)+' as read" title="Mark as read">'+icon('check')+'</button>':'<span class="notification-seen">Read</span>')+'</article>';
}
async function refreshNotifications(showError=false){
 if(inboxBusy||readBusy)return;inboxBusy=true;const generation=inboxGeneration;
 try{const result=await api(notificationURL());if(generation!==inboxGeneration)return;inbox=result;inboxLoaded=true;inboxError='';bellState();if(page==='inbox'&&$('#overlay').hidden)render()}
 catch(e){if(generation===inboxGeneration&&(showError||page==='inbox')){inboxError='Could not refresh notifications. Try again.';if(page==='inbox')render()}}
 finally{inboxBusy=false}
}
async function readAlerts(ids){
 if(!ids.length)return true;if(readBusy)return false;readBusy=true;inboxGeneration++;
 try{inbox=await api(notificationURL(),'POST',{ids});inboxLoaded=true;inboxError='';bellState();if(page==='inbox')render();return true}
 catch(e){toast(e.message);return false}finally{readBusy=false}
}
async function openAlert(n){
 if(!n)return;if(busy||loading)return toast('Wait for your current workspace operation.');
 if(!n.read_at)await readAlerts([n.id]);
 if(teamId!==n.workspace_id)await switchTeam(n.workspace_id);else await load();
 if(teamId!==n.workspace_id)return toast('Workspace access is no longer available.');
 const t=store?.tasks.find(t=>t.id===n.task_id&&!t.archived);
 if(!t||taskProject(t)?.archived){go('inbox');return toast('This task is no longer active.')}
 go('board',t.project);taskModal(t)
}
function canSync(){return !document.hidden&&!!store&&!!teamId&&!busy&&!loading&&!syncBusy&&$('#overlay').hidden&&page!=='settings'&&!document.activeElement?.matches('input,textarea,select,[contenteditable]')}
async function syncWorkspace(){
 if(!canSync())return;syncBusy=true;const target=teamId,oldVersion=version;
 try{
  const r=await fetch('/api/teams/'+target);
  if(target!==teamId||oldVersion!==version||busy||loading||!$('#overlay').hidden||document.activeElement?.matches('input,textarea,select,[contenteditable]'))return;
  if(r.status===404||r.status===403){await switchTeam('');toast('Team workspace access has been removed.');return}
  if(!r.ok)return;const result=await r.json();
  if(target!==teamId||oldVersion!==version||busy||loading||!$('#overlay').hidden||document.activeElement?.matches('input,textarea,select,[contenteditable]')||page==='settings')return;
  if(result.version!==version){store=result.data;version=result.version;teamRole=result.role;teamMemberId=result.memberId;render();if(page==='team'&&manager())await loadInvites();toast('Workspace updated')}
 }catch{}finally{syncBusy=false}
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(b.id!=='inbox-open'&&d.inboxFilter===undefined&&!d.readNotification&&!d.openNotification&&!['refresh-notifications','read-all'].includes(d.act))return;
 e.preventDefault();e.stopImmediatePropagation();
 if(b.id==='inbox-open'){close();go('inbox');await refreshNotifications(true)}
 else if(d.inboxFilter!==undefined){inboxFilter=d.inboxFilter;render()}
 else if(d.act==='refresh-notifications')await refreshNotifications(true);
 else if(d.act==='read-all'){if(await readAlerts(inbox.items.filter(n=>!n.read_at).map(n=>n.id)))toast('Notifications marked as read')}
 else if(d.readNotification)await readAlerts([d.readNotification]);
 else if(d.openNotification)await openAlert(inbox.items.find(n=>n.id===d.openNotification))
},true);
async function startApp(){await load();await refreshNotifications();setInterval(()=>{if(!document.hidden){syncWorkspace();refreshNotifications()}},25000)}
