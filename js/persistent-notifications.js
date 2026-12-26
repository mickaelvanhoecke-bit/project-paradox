/* Server-backed notification inbox. No push, no local storage, no sensitive payload. */
(function(g){"use strict";
const labels=Object.freeze({
 crisis_open:["crise","Crise ouverte","Consultez les crises de cette équipe."],
 message_received:["message","Nouveau message","Consultez la messagerie de cette équipe."],
 phase_1:["phase","Phase 1 active","La phase de la session a changé."],
 phase_2:["phase","Phase 2 active","La phase de la session a changé."],
 phase_3:["phase","Phase 3 active","La phase de la session a changé."],
 phase_4:["phase","Phase 4 active","La phase de la session a changé."],
 generic_started:["phase","Simulation démarrée","Le scénario a démarré. Consultez la simulation."],
 generic_phase_advanced:["phase","Nouvelle phase active","Le scénario a changé de phase."],
 generic_finished:["phase","Simulation terminée","La simulation est terminée."],
 generic_event_revealed:["crise","Événement révélé","Consultez les événements révélés de la simulation."],
 arbitrage_rejected:["decision","Arbitrage refusé","Un retour est disponible."],
 arbitrage_received:["decision","Arbitrage transmis","Un arbitrage est disponible."],
 arbitrage_validated:["decision","Arbitrage validé","Un retour est disponible."],
 arbitrage_supplement:["decision","Complément demandé","Un complément est demandé."]
});
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
function create({scope,ctx,sb,isCurrent,onStatus,onInsert,window=g}){
 if(!uuid(ctx.actorId)||!uuid(ctx.sessionId)||!sb||ctx.selectedTeam&&!uuid(ctx.selectedTeam))throw Error("Contexte notification invalide");
 let entries=[],listeners=new Set(),disposed=false,loading=false,pending=false,channel=null,timer=null,debounce=null,writing=false,epoch=0,insertPending=false;
 const current=()=>!disposed&&isCurrent();
 const snap=()=>Object.freeze(entries.map(x=>Object.freeze({...x})));
 const notify=()=>{for(const l of listeners)try{l(snap(),{type:"sync"})}catch{}};
 const status=text=>{if(current())onStatus?.(text)};
 const clear=()=>{entries=[];notify()};
 function normalize(r){
  const label=labels[r?.event_code],at=Date.parse(r?.created_at);
  if(!label||r.kind!==label[0]||!uuid(r.id)||!Number.isFinite(at)||r.recipient_id!==ctx.actorId||r.recipient_role!==ctx.role||r.session_id!==ctx.sessionId||r.dismissed!==false)return null;
  if(ctx.role==="team"&&r.recipient_team_id!==ctx.selectedTeam)return null;
  if(r.team_id!=null&&!ctx.allowed.has(r.team_id))return null;
  if(ctx.selectedTeam&&r.team_id!=null&&r.team_id!==ctx.selectedTeam)return null;
  const name=typeof ctx.allowed.get(r.team_id)?.name==="string"?ctx.allowed.get(r.team_id).name.slice(0,80):"";
  return {id:r.id,type:label[0],title:label[1],body:(name?name+" · ":"")+label[2],createdAt:at,demo:false,read:r.is_read===true};
 }
 async function refresh(){
  if(!current())return;if(loading||writing){pending=true;return}
  loading=true;const e=++epoch;
  try{
   let req=sb.from("pp_notifications").select("id,recipient_id,recipient_role,recipient_team_id,session_id,team_id,kind,event_code,created_at,is_read,dismissed")
    .eq("recipient_id",ctx.actorId).eq("session_id",ctx.sessionId).eq("dismissed",false);
   if(ctx.selectedTeam)req=req.or("team_id.is.null,team_id.eq."+ctx.selectedTeam);
   const {data,error}=await req.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
   if(!current()||e!==epoch)return;
   if(error||!Array.isArray(data))throw error||Error("Réponse invalide");
   entries=data.map(normalize).filter(Boolean);notify();status("Historique synchronisé · 100 derniers événements");
  }catch{if(current()&&e===epoch){clear();status("Synchronisation indisponible · nouvelle tentative automatique")}}
  finally{loading=false;if(pending&&current()){pending=false;schedule()}}
 }
 function schedule(){if(!current()||debounce!==null)return;debounce=window.setTimeout(()=>{debounce=null;if(current()&&insertPending){insertPending=false;try{onInsert?.()}catch{/* hint only */}}void refresh()},350)}
 function scheduleInsert(){if(!current())return;insertPending=true;schedule()}
 async function update(ids,values){
  if(!current()||!ids.length||writing)return 0;
  writing=true;++epoch;
  try{
   const currentIds=new Set(entries.map(n=>n.id));ids=ids.filter(id=>currentIds.has(id));
   if(!ids.length)return 0;
   const {data,error}=await sb.from("pp_notifications").update(values).eq("recipient_id",ctx.actorId).eq("session_id",ctx.sessionId).in("id",ids).select("id");
   if(!current())return 0;
   if(error||!Array.isArray(data)||data.length!==ids.length)throw Error("Écriture non confirmée");
   status("Synchronisation en cours…");return data.length;
  }catch{if(current())status("Modification non confirmée · prochaine synchronisation");return 0}
  finally{writing=false;if(current())schedule()}
 }
 const onOnline=()=>schedule(),onVisible=()=>{if(window.document.visibilityState==="visible")schedule()};
 function start(){
  if(!current())return;
  window.addEventListener("online",onOnline);window.document.addEventListener("visibilitychange",onVisible);
  timer=window.setInterval(()=>{if(window.document.visibilityState==="visible")schedule()},30000);
  // Only uses RLS-filtered Realtime as an invalidation hint; fetch is authoritative.
  try{
   channel=sb.channel("pp-notify-"+scope).on("postgres_changes",{event:"INSERT",schema:"public",table:"pp_notifications",filter:"recipient_id=eq."+ctx.actorId},scheduleInsert)
    .on("postgres_changes",{event:"UPDATE",schema:"public",table:"pp_notifications",filter:"recipient_id=eq."+ctx.actorId},schedule)
    .subscribe(()=>schedule());
  }catch{/* Poll fallback always active. */}
  void refresh();
 }
 function destroy(){if(disposed)return;disposed=true;++epoch;window.removeEventListener("online",onOnline);window.document.removeEventListener("visibilitychange",onVisible);if(timer!==null)window.clearInterval(timer);if(debounce!==null)window.clearTimeout(debounce);if(channel)try{Promise.resolve(sb.removeChannel(channel)).catch(()=>{})}catch{};listeners.clear();entries=[]}
 return {scope,start,destroy,refresh,snapshot:snap,unread:()=>entries.filter(x=>!x.read).length,filter:(mode,kind)=>snap().filter(x=>(mode!=="unread"||!x.read)&&(kind==="all"||x.type===kind)),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},markRead:id=>update([id],{is_read:true}),markAllRead:()=>update(entries.filter(x=>!x.read).map(x=>x.id),{is_read:true}),dismiss:id=>update([id],{dismissed:true,is_read:true}),clearRead:()=>update(entries.filter(x=>x.read).map(x=>x.id),{dismissed:true}),publish:()=>false,reset:clear};
}
g.PPPersistentNotifications=Object.freeze({create});
})(window);
