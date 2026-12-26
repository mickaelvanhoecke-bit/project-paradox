/* Team communication. The database, not the UI, enforces identity and thread scope. */
window.PP=window.PP||{};
PP.messageRuntime=null;PP.messageDemo=new Map();PP.messageDrafts=new Map();PP.gmMessageTeamId=null;
PP.messageRole=()=>PP.state.profile?.role;
PP.messageCanUse=()=>["gm","candide","team"].includes(PP.messageRole())&&(PP.state.mode==="live"||String(PP.state.mode).startsWith("demo-"));
PP.messageStop=()=>{
 const m=PP.messageRuntime;PP.messageRuntime=null;
 if(!m)return;
 if(m.poll)clearInterval(m.poll);
 if(m.channel&&PP.state.supabase)Promise.resolve(PP.state.supabase.removeChannel(m.channel)).catch(()=>{});
};
PP.messageReset=()=>{
 PP.messageStop();PP.messageDemo.clear();PP.messageDrafts.clear();PP.gmMessageTeamId=null;
 for(const view of ["gm","team"]){const list=document.getElementById(view+"-message-list");if(list)list.replaceChildren();const input=document.getElementById(view+"-message-input");if(input)input.value="";}
};
PP.messageContext=()=>{
 if(!PP.messageCanUse())return null;
 let view;
 for(const v of ["gm","team"])if(!document.getElementById(v+"-view")?.classList.contains("hidden")&&!document.getElementById(v+"-tab-messages")?.classList.contains("hidden")){view=v;break;}
 if(!view||view==="gm"&&PP.messageRole()!=="gm")return null;
 const teams=PP.state.teams||[],session=PP.state.activeSession;
 let tid;
 if(view==="gm"){
  const s=document.getElementById("gm-message-team-select");if(!s)return null;
  if(!teams.some(t=>t.id===PP.gmMessageTeamId))PP.gmMessageTeamId=teams[0]?.id||null;
  const signature=JSON.stringify(teams.map(t=>[t.id,t.name]));
  if(s.dataset.signature!==signature){s.dataset.signature=signature;s.replaceChildren();for(const t of teams){const option=document.createElement("option");option.value=t.id;option.textContent=t.name;s.append(option);}}
  s.disabled=!teams.length;s.value=PP.gmMessageTeamId||"";tid=PP.gmMessageTeamId;
 }else tid=PP.state.mode==="live"&&PP.messageRole()==="team"?PP.state.profile.team_id:PP.state.selectedTeamId;
 const team=teams.find(t=>t.id===tid);
 const key=[PP.authRouteVersion,PP.state.mode,view,session?.id,team?.id].join(":");
 return {view,team,session,key};
};
PP.messageRender=(m,rows,{preserveScroll=false}={})=>{
 if(PP.messageRuntime!==m)return;
 const list=document.getElementById(m.view+"-message-list");if(!list)return;
 const signature=JSON.stringify(rows);if(m.signature===signature)return;m.signature=signature;
 const previousHeight=list.scrollHeight, previousTop=list.scrollTop;
 const bottom=previousHeight-list.clientHeight-previousTop<35||!list.childElementCount;
 list.replaceChildren();
 if(!rows.length)list.append(PP.adminElement("p","Aucun message dans ce fil pour le moment.","muted-text"));
 for(const row of rows){
   const own=PP.state.mode==="live"?row.author_id===PP.state.user?.id:row.author_id===("demo-"+PP.messageRole());
   const bubble=PP.adminElement("div","","message-bubble"+(own?" own":""));
   const role={gm:"Maître du Jeu",candide:"Candide",team:"Équipe"}[row.author_role]||"Utilisateur";
   const meta=PP.adminElement("div","","message-meta");
   meta.append(PP.adminElement("strong",String(row.author_name||role)),PP.adminElement("span",role),PP.adminElement("time",PP.formatTime(row.created_at)));
   bubble.append(meta,PP.adminElement("p",String(row.body||""),"message-body"));list.append(bubble);
 }
 if(preserveScroll)list.scrollTop=previousTop+Math.max(0,list.scrollHeight-previousHeight);
 else if(bottom)list.scrollTop=list.scrollHeight;
};
PP.messageDemoRows=(team)=>{
 if(!PP.messageDemo.has(team.id)){
 const time=new Date().toISOString();
 PP.messageDemo.set(team.id,[
  {id:"demo-message-1",author_id:"demo-candide",author_role:"candide",author_name:"Candide (Démo)",body:"Bonjour ! Comment avance votre réflexion sur les décisions de la phase ?",created_at:time},
  {id:"demo-message-2",author_id:"demo-team",author_role:"team",author_name:team.name,body:"Nous préparons nos arbitrages et comparerons les impacts avant de soumettre notre réponse.",created_at:time}
 ]);
 }return PP.messageDemo.get(team.id);
};
// A stable cursor is scoped to the current team, with UUID tie-breaking.
PP.messagePageSize=100;
PP.messageFields="id,team_id,author_id,author_name,author_role,body,created_at";
PP.messageMerge=(...groups)=>{
 const rows=new Map();for(const list of groups)for(const row of list)rows.set(row.id,row);
 const fraction=value=>(String(value).match(/\.(\d+)(?:Z|[+-])/i)?.[1]||"").padEnd(6,"0");
 return [...rows.values()].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||fraction(a.created_at).localeCompare(fraction(b.created_at))||String(a.id).localeCompare(String(b.id)));
};
PP.messagePageQuery=(m,before=null)=>{
 let q=PP.state.supabase.from("team_messages").select(PP.messageFields).eq("team_id",m.team.id);
 if(before){
   const date=String(before.created_at||""),id=String(before.id||"");
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(date)||!Number.isFinite(Date.parse(date))||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))throw Error("Historique invalide. Rechargez la discussion.");
   q=q.or(`created_at.lt.${date},and(created_at.eq.${date},id.lt.${id})`);
 }
 return q.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(PP.messagePageSize);
};
PP.messageUpdateOlder=(m)=>{
 const btn=document.getElementById(m.view+"-message-older");
 if(btn){btn.classList.toggle("hidden",!m.hasOlder);btn.disabled=!!m.loadingOlder;btn.textContent=m.loadingOlder?"Chargement…":"Charger les messages précédents";}
};
PP.messageSetStatus=(m)=>{
 if(PP.messageRuntime!==m)return;
 const status=document.getElementById(m.view+"-message-status");
 status.textContent=PP.state.mode==="live"?"Fil d’équipe · "+m.rows.length+" message(s) affiché(s)"+(m.hasOlder?" · historique disponible":""):"Démo : échanges fictifs et isolés.";
 PP.messageUpdateOlder(m);
};
PP.messageLoad=()=>{
 const m=PP.messageRuntime;if(!m?.team)return Promise.resolve();
 if(m.loading){m.pending=true;return m.promise;}
 m.loading=true;
 m.promise=(async()=>{
  do {
   m.pending=false;const status=document.getElementById(m.view+"-message-status");
   try{
    if(PP.state.mode!=="live"){if(PP.messageRuntime!==m)return;m.rows=PP.messageMerge(PP.messageDemoRows(m.team));m.hasOlder=false;PP.notificationObserveMessages?.(m,m.rows);}
    else{
      const {data,error}=await PP.messagePageQuery(m);
      if(PP.messageRuntime!==m)return;
      if(error)throw Error("La discussion est momentanément indisponible.");
      const recent=PP.messageMerge(data||[]), knownIds=new Set(m.rows.map(row=>row.id));
      if(!recent.length){
        // RLS may return no rows after an access suspension; discard cached history.
        m.rows=[];m.hasOlder=false;m.historyEpoch++;PP.notificationMessageUnavailable?.(m);
      }else if(!m.rows.length||!recent.some(row=>knownIds.has(row.id))){
        // No overlap (e.g. >100 new messages): restart from the latest contiguous window.
        m.rows=recent;m.hasOlder=recent.length===PP.messagePageSize;m.historyEpoch++;
      }else{
        m.rows=PP.messageMerge(m.rows,recent);
        if(recent.length<PP.messagePageSize){m.rows=recent;m.hasOlder=false;m.historyEpoch++;}
      }
      // Only a freshly fetched recent page, never historical pagination or raw Realtime payload.
      PP.notificationObserveMessages?.(m,recent);
    }
    if(PP.messageRuntime!==m)return;
    PP.messageRender(m,m.rows);PP.messageSetStatus(m);
   }catch(error){if(PP.messageRuntime===m){m.rows=[];m.hasOlder=false;m.historyEpoch++;PP.notificationMessageUnavailable?.(m);PP.messageRender(m,[]);PP.messageUpdateOlder(m);status.textContent=error.message;}}
  }while(m.pending&&PP.messageRuntime===m);
 })().finally(()=>{m.loading=false;});
 return m.promise;
};
PP.messageLoadOlder=async()=>{
 const m=PP.messageRuntime;
 if(!m?.team||!m.hasOlder||m.loadingOlder||!m.rows.length||PP.state.mode!=="live"||PP.messageContext()?.key!==m.key)return;
 const epoch=m.historyEpoch,oldest=m.rows[0];m.loadingOlder=true;PP.messageUpdateOlder(m);
 try{
   const {data,error}=await PP.messagePageQuery(m,oldest);
   if(PP.messageRuntime!==m||m.historyEpoch!==epoch)return;
   if(error)throw Error("Historique momentanément indisponible. Réessayez.");
   const rows=data||[];
   m.rows=PP.messageMerge(rows,m.rows);m.hasOlder=rows.length===PP.messagePageSize;
   PP.messageRender(m,m.rows,{preserveScroll:true});PP.messageSetStatus(m);
 }catch(error){if(PP.messageRuntime===m)document.getElementById(m.view+"-message-status").textContent=error.message;}
 finally{m.loadingOlder=false;if(PP.messageRuntime===m)PP.messageUpdateOlder(m);}
};
PP.messagesEnsureSync=()=>{
 const ctx=PP.messageContext();
 if(!ctx){PP.messageStop();return;}
 if(PP.messageRuntime?.key===ctx.key)return;
 PP.messageStop();const m={...ctx,loading:false,pending:false,sending:false,signature:null,channel:null,poll:null,rows:[],hasOlder:false,loadingOlder:false,historyEpoch:0};PP.messageRuntime=m;PP.notificationMessageThreadChanged?.(m);
 const title=document.getElementById(m.view+"-message-title"),status=document.getElementById(m.view+"-message-status"),list=document.getElementById(m.view+"-message-list"),input=document.getElementById(m.view+"-message-input"),send=document.getElementById(m.view+"-message-send");
 title.textContent=m.team?"Discussion · "+m.team.name:"Aucune équipe sélectionnée";
 list.replaceChildren();PP.messageUpdateOlder(m);input.value=PP.messageDrafts.get(m.key)||"";input.disabled=send.disabled=!m.team;
 if(!m.team){status.textContent="Sélectionnez une équipe pour consulter la discussion.";return;}
 status.textContent="Chargement des messages…";
 PP.messageLoad();
 if(PP.state.mode==="live"){
   const sb=PP.state.supabase;
   // Only one scoped realtime channel & polling fallback while a message tab is visible.
   if(typeof sb.channel==="function"){
      m.channel=sb.channel("pp-messages-"+m.team.id).on("postgres_changes",{event:"INSERT",schema:"public",table:"team_messages",filter:"team_id=eq."+m.team.id},()=>{if(PP.messageRuntime===m)PP.messageLoad();}).subscribe();
   }
   m.poll=setInterval(()=>{if(PP.messageRuntime===m)PP.messageLoad();},6000);
 }
};
PP.messageSend=async e=>{
 e.preventDefault();const m=PP.messageRuntime;if(!m?.team||m.sending||!PP.messageCanUse()||PP.messageContext()?.key!==m.key)return;
 const input=document.getElementById(m.view+"-message-input"),send=document.getElementById(m.view+"-message-send"),status=document.getElementById(m.view+"-message-status");
 const body=input.value.trim();if(!body||body.length>2000)return;
 m.sending=true;send.disabled=true;
 try{
   if(PP.state.mode==="live"){
     const {error}=await PP.state.supabase.from("team_messages").insert({team_id:m.team.id,body});
     if(error)throw Error("Message non envoyé. Vérifiez votre accès et réessayez.");
   }else{
     const role=PP.messageRole();PP.messageDemoRows(m.team).push({id:"demo-"+Date.now(),author_id:"demo-"+role,author_role:role,author_name:role==="team"?m.team.name:PP.state.profile?.display_name||role,body,created_at:new Date().toISOString()});
   }
   // The sent text may only be removed if the same draft still exists.
   const active=PP.messageRuntime;
   if(active?.key===m.key){
     const currentInput=document.getElementById(active.view+"-message-input");
     if(currentInput.value.trim()===body){currentInput.value="";PP.messageDrafts.delete(m.key);}
     else PP.messageDrafts.set(m.key,currentInput.value);
     await PP.messageLoad();
   }else if(PP.messageDrafts.get(m.key)?.trim()===body)PP.messageDrafts.delete(m.key);
 }catch(error){if(PP.messageRuntime===m)status.textContent=error.message;}
 finally{m.sending=false;if(PP.messageRuntime===m)send.disabled=false;}
};
PP.bindMessageEvents=()=>{
 for(const v of ["gm","team"]){
   document.getElementById(v+"-message-form")?.addEventListener("submit",PP.messageSend);
   document.getElementById(v+"-message-older")?.addEventListener("click",PP.messageLoadOlder);
   document.getElementById(v+"-message-input")?.addEventListener("input",e=>{const m=PP.messageRuntime;if(m?.view===v)PP.messageDrafts.set(m.key,e.target.value);});
   document.querySelectorAll("#"+v+"-nav-tabs .nav-tab").forEach(btn=>btn.addEventListener("click",PP.messagesEnsureSync));
 }
 document.getElementById("gm-message-team-select")?.addEventListener("change",e=>{PP.gmMessageTeamId=e.target.value;PP.messagesEnsureSync();});
};
