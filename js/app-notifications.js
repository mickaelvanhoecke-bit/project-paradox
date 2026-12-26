/* Centre de notifications candidat — lecture seule, sans stockage partagé, sans push.
 * Les événements live sont dérivés exclusivement de snapshots et pages de messages
 * réellement reçus par les chemins existants, après validation de leur portée.
 * N'ajoute ni requête, ni abonnement Realtime, ni appel réseau, ni écriture Supabase.
 */
(function(global){
"use strict";
const PP=global.PP=global.PP||{};
let runtime=null,serial=0;
const validId=id=>typeof id==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(id);
const ts=value=>{const n=Date.parse(value);return Number.isFinite(n)?n:null};
const setBounded=(set,value,limit=2500)=>{set.add(value);while(set.size>limit)set.delete(set.values().next().value)};
const roleSet=new Set(["gm","team","candide"]);
const state=()=>PP.state||{};
const visible=id=>{const e=global.document.getElementById(id);return !!e&&!e.hidden&&!e.classList.contains("hidden")};
const safeTeamName=t=>typeof t?.name==="string"?t.name.trim().slice(0,80):"";
const live=ctx=>ctx.mode==="live";

function context(){
 const s=state(),role=s.profile?.role,mode=s.mode,session=s.activeSession;
 if(!roleSet.has(role)||!["live","demo-gm","demo-team","demo-candide"].includes(mode)||!validId(session?.id))return null;
 if(visible("login-screen"))return null;
 if(mode==="live"&&(!validId(s.user?.id)||s.profile.active!==true))return null;
 if(mode!=="live"&&(!mode.startsWith("demo-")||mode!==("demo-"+role)))return null;
 if(!(s.sessions||[]).some(row=>row.id===session.id))return null;
 const gmView=visible("gm-view"),teamView=visible("team-view");
 if(gmView===teamView || (gmView&&role!=="gm"))return null;
 const view=gmView?"gm":"team";
 // Verify each team belongs to current session; do not rely on selected DOM values.
 const available=(s.teams||[]).filter(row=>validId(row?.id)&&row.session_id===session.id);
 const teams=new Map(available.map(t=>[t.id,t]));
 let selectedTeam=null;
 if(view==="team"){
   if(mode==="live"&&role==="team"){
     if(!validId(s.profile.team_id)||s.selectedTeamId!==s.profile.team_id)return null;
     selectedTeam=s.profile.team_id;
   }else selectedTeam=s.selectedTeamId;
   if(!validId(selectedTeam)||!teams.has(selectedTeam))return null;
 }
 const allowed=view==="gm"?teams:new Map([[selectedTeam,teams.get(selectedTeam)]]);
 const key=JSON.stringify([PP.authRouteVersion||0,mode,s.user?.id||"demo",role,view,session.id,selectedTeam,[...allowed.keys()].sort()]);
 return {key,sessionId:session.id,mode,role,view,selectedTeam,allowed,actorId:s.user?.id||"demo-"+role};
}
function reset(){
 const old=runtime;runtime=null;
 try{old?.center.destroy()}catch{}
 try{old?.persistent?.destroy()}catch{}
 try{const host=global.document.getElementById("pp-notification-host");if(host){host.hidden=true;host.replaceChildren()}}catch{}
}
function safe(fn){return function(...args){try{return fn(...args)}catch{reset();/* Auxiliary UI must not interfere with the game. */return undefined}}}
PP.notificationReset=reset;
function ensure(){
 const ctx=context(),host=global.document.getElementById("pp-notification-host"),ui=global.PPNotificationUI;
 if(!ctx||!host||!ui){reset();return null}
 if(runtime?.key===ctx.key){runtime.ctx=ctx;return runtime}
 reset();
 const scope="pp-app-"+(++serial);
 let persistent=null;
 if(live(ctx)&&PP.CONFIG?.PERSISTENT_NOTIFICATIONS===true){
   persistent=global.PPPersistentNotifications.create({scope,ctx,sb:state().supabase,isCurrent:()=>runtime?.scope===scope&&context()?.key===ctx.key,onStatus:text=>{const el=host.querySelector(".ppn-subtitle");if(el)el.textContent=text},onInsert:()=>{
     // A submitted generic decision does not change runtime/values. Its staff-only notification
     // gives a metadata-only invalidation hint; do not put decision rows (text) on Realtime.
     // Even a forged hint can only trigger a route-checked RLS fetch of the current view.
     if(PP.CONFIG?.GENERIC_REALTIME===true&&runtime?.scope===scope&&context()?.key===ctx.key&&global.document.getElementById(ctx.view==='gm'?'gm-view':'team-view')?.classList.contains('pp-generic'))
       Promise.resolve(PP.genericEngineRefresh?.(ctx.view,true)).catch(()=>{});
   }});
 }
 const store=persistent||ui.createNotificationStore({scope,maxItems:100,allowReal:live(ctx)});
 const center=ui.mountNotificationCenter(host,{scope,store,showSystemSettings:false,serverBacked:!!persistent,emptyText:persistent?"Aucune notification affichée.":"Aucune notification locale.",description:persistent?"Synchronisation…":live(ctx)?"Session active · événements observés dans cette page":"Mode Démo isolé · événements fictifs locaux"});
 runtime={key:ctx.key,ctx,scope,center,store,persistent,initialized:false,phase:null,phaseSeq:0,crises:new Map(),seenObservations:new Set(),latestObsAt:null,messageTrack:null};
 host.hidden=false;
 persistent?.start();
 return runtime;
}
function emit(rt,id,type,title,body,createdAt){
 if(runtime!==rt||context()?.key!==rt.key||!validId(id))return false;
 return rt.center.publish({id,scope:rt.scope,type,title,body,createdAt:createdAt||Date.now(),demo:!live(rt.ctx)});
}
function scopedCrises(ctx,rows){return (rows||[]).filter(r=>validId(r?.id)&&r.session_id===ctx.sessionId&&ctx.allowed.has(r.team_id))}
function scopedObservations(ctx,rows){return (rows||[]).filter(r=>validId(r?.id)&&r.session_id===ctx.sessionId&&ctx.allowed.has(r.team_id))}
function phaseOf(session){const value=Number(session?.current_phase);return Number.isInteger(value)&&value>=1&&value<=4?value:null}
function decisionTag(content){
 const text=typeof content==="string"?content:"";
 if(/^\[FEEDBACK GM • VALIDÉ\]/.test(text))return "validated";
 if(/^\[FEEDBACK GM • COMPLÉMENT\]/.test(text))return "supplement";
 if(/^\[ARBITRAGE(?:\s|\])/.test(text))return "arbitrage";
 return null;
}
function observeSnapshot(){
 const rt=ensure();if(!rt||rt.persistent)return;
 const s=state(),ctx=rt.ctx;
 // The live caller is only the successful, route-checked refresh path (or
 // its completed initial routing). Demo calls reflect its separate local data.
 const phase=phaseOf(s.activeSession),crises=scopedCrises(ctx,s.paradoxes),obs=scopedObservations(ctx,s.observations);
 if(rt.initialized&&rt.phase!==null&&phase!==null&&phase!==rt.phase){
   emit(rt,"phase:"+ (++rt.phaseSeq),"phase","Phase "+phase+" active","Le changement de phase est visible dans la session.");
 }
 rt.phase=phase;
 const currentCrises=new Map();
 for(const row of crises){
   const old=rt.crises.get(row.id),status=String(row.status||""),cycles=(old?.cycles||0)+((status==="open"&&old?.status!=="open")?1:0);
   currentCrises.set(row.id,{status,cycles});
   if(!rt.initialized||status!=="open"||old?.status==="open")continue;
   const teamName=safeTeamName(ctx.allowed.get(row.team_id)),title=typeof row.title==="string"?row.title.trim().slice(0,100):"";
   // Do not copy crisis description; only a title already visible in the selected authorized view.
   emit(rt,"crise:"+row.id+":"+cycles,"crise",title?"Crise ouverte — "+title:"Crise ouverte",(teamName?teamName+" · ":"")+"Consultez les crises de la session.",ts(row.created_at));
 }
 // Preserve a bounded history for rows temporarily absent (e.g. snapshot window),
 // so a repeated existing open row is not a new event.
 for(const [id,value] of currentCrises){rt.crises.delete(id);rt.crises.set(id,value)}
 while(rt.crises.size>2500)rt.crises.delete(rt.crises.keys().next().value);
 const latestBefore=rt.latestObsAt;let latest=latestBefore;
 const ordered=[...obs].sort((a,b)=>(ts(a.created_at)??0)-(ts(b.created_at)??0)||String(a.id).localeCompare(String(b.id)));
 for(const row of ordered){
   const seen=rt.seenObservations.has(row.id);setBounded(rt.seenObservations,row.id);
   const at=ts(row.created_at);if(at!==null)latest=latest===null?at:Math.max(latest,at);
   if(!rt.initialized||seen||at===null||(latestBefore!==null&&at<latestBefore))continue;
   const tag=decisionTag(row.content);if(!tag)continue; // never notify private notes, configuration or free-text content.
   if(row.author_id&&row.author_id===ctx.actorId)continue;
   if(tag==="arbitrage"&&ctx.role==="team")continue; // shared account cannot identify which student submitted.
   const teamName=safeTeamName(ctx.allowed.get(row.team_id));
   const title=tag==="validated"?"Arbitrage validé":tag==="supplement"?"Complément demandé":"Arbitrage transmis";
   emit(rt,"decision:"+row.id,"decision",title,(teamName?teamName+" · ":"")+"Un retour est disponible dans les arbitrages de cette équipe.",at);
 }
 rt.latestObsAt=latest;
 rt.initialized=true;
}
PP.notificationObserveSnapshot=safe(observeSnapshot);
PP.notificationOnRender=safe(function(){
 // Render/preview/team switch can change context. Live optimistic renders must never
 // emit an event; only the completed permission-checked snapshot is authoritative.
 const rt=ensure();if(rt&&!live(rt.ctx))observeSnapshot();
});
function clearThread(rt){
 for(const n of rt.store.snapshot())if(n.type==="message")rt.store.dismiss(n.id);
 rt.messageTrack=null;
}
function messageThreadChanged(m){
 const rt=runtime;if(!rt||rt.persistent||PP.messageRuntime!==m||rt.ctx.key!==context()?.key)return;
 if(rt.messageTrack&&(rt.messageTrack.key!==m.key||rt.messageTrack.teamId!==m.team?.id))clearThread(rt);
}
PP.notificationMessageThreadChanged=safe(messageThreadChanged);
function messageUnavailable(m){
 const rt=runtime;if(!rt||rt.persistent||PP.messageRuntime!==m||rt.ctx.key!==context()?.key)return;
 clearThread(rt);
}
PP.notificationMessageUnavailable=safe(messageUnavailable);
function observeMessages(m,recent){
 const rt=runtime;if(!rt||rt.persistent||PP.messageRuntime!==m||!rt.initialized)return;
 const ctx=context();if(!ctx||ctx.key!==rt.key||m.session?.id!==ctx.sessionId||!ctx.allowed.has(m.team?.id))return;
 const actual=PP.messageContext?.();if(!actual||actual.key!==m.key||actual.team?.id!==m.team?.id)return;
 // Scope the message stream strictly to the currently opened visible thread.
 // GM selections are legitimate within the session but changing thread resets that
 // thread's message baseline and clears the previous thread's notification entries.
 let track=rt.messageTrack;
 const newThread=track?.key!==m.key||track?.teamId!==m.team.id;
 if(newThread){
   clearThread(rt);
   track=rt.messageTrack={key:m.key,teamId:m.team.id,seen:new Set(),latestAt:null,initialized:false};
 }
 const before=track.latestAt;let latest=before;
 for(const row of (recent||[]).filter(row=>validId(row?.id)&&(!live(ctx)||row.team_id===m.team.id))){
   const seen=track.seen.has(row.id);setBounded(track.seen,row.id);
   const at=ts(row.created_at);if(at!==null)latest=latest===null?at:Math.max(latest,at);
   if(!track.initialized||seen||at===null||(before!==null&&at<before)||!roleSet.has(row.author_role)||!validId(row.author_id)||row.author_id===ctx.actorId)continue;
   const name=safeTeamName(ctx.allowed.get(m.team.id));
   // No private body/author data copied into notifications.
   emit(rt,"message:"+row.id,"message","Nouveau message",(name?name+" · ":"")+"Consultez le fil de discussion ouvert.",at);
 }
 track.latestAt=latest;track.initialized=true;
}
PP.notificationObserveMessages=safe(observeMessages);
/* No new subscription. The existing message page loader is the only message source;
   background messages received while its tab is closed cannot be announced yet. */
})(window);
