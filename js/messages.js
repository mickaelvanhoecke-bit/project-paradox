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
PP.messageRender=(m,rows)=>{
 if(PP.messageRuntime!==m)return;
 const list=document.getElementById(m.view+"-message-list");if(!list)return;
 const signature=JSON.stringify(rows);if(m.signature===signature)return;m.signature=signature;
 const bottom=list.scrollHeight-list.clientHeight-list.scrollTop<35||!list.childElementCount;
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
 if(bottom)list.scrollTop=list.scrollHeight;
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
PP.messageLoad=()=>{
 const m=PP.messageRuntime;if(!m?.team)return Promise.resolve();
 if(m.loading){m.pending=true;return m.promise;}
 m.loading=true;
 m.promise=(async()=>{
  do {
   m.pending=false;const status=document.getElementById(m.view+"-message-status");
   try{
    let rows;
    if(PP.state.mode!=="live")rows=PP.messageDemoRows(m.team);
    else{
      const {data,error}=await PP.state.supabase.from("team_messages").select("id,author_id,author_name,author_role,body,created_at").eq("team_id",m.team.id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(error)throw Error("La discussion est momentanément indisponible.");
      rows=(data||[]).slice().reverse();
    }
    if(PP.messageRuntime!==m)return;
    PP.messageRender(m,rows);status.textContent=PP.state.mode==="live"?"Fil d’équipe · "+rows.length+" dernier(s) message(s)":"Démo : échanges fictifs et isolés.";
   }catch(error){if(PP.messageRuntime===m)status.textContent=error.message;}
  }while(m.pending&&PP.messageRuntime===m);
 })().finally(()=>{m.loading=false;});
 return m.promise;
};
PP.messagesEnsureSync=()=>{
 const ctx=PP.messageContext();
 if(!ctx){PP.messageStop();return;}
 if(PP.messageRuntime?.key===ctx.key)return;
 PP.messageStop();const m={...ctx,loading:false,pending:false,sending:false,signature:null,channel:null,poll:null};PP.messageRuntime=m;
 const title=document.getElementById(m.view+"-message-title"),status=document.getElementById(m.view+"-message-status"),list=document.getElementById(m.view+"-message-list"),input=document.getElementById(m.view+"-message-input"),send=document.getElementById(m.view+"-message-send");
 title.textContent=m.team?"Discussion · "+m.team.name:"Aucune équipe sélectionnée";
 list.replaceChildren();input.value=PP.messageDrafts.get(m.key)||"";input.disabled=send.disabled=!m.team;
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
   document.getElementById(v+"-message-input")?.addEventListener("input",e=>{const m=PP.messageRuntime;if(m?.view===v)PP.messageDrafts.set(m.key,e.target.value);});
   document.querySelectorAll("#"+v+"-nav-tabs .nav-tab").forEach(btn=>btn.addEventListener("click",PP.messagesEnsureSync));
 }
 document.getElementById("gm-message-team-select")?.addEventListener("change",e=>{PP.gmMessageTeamId=e.target.value;PP.messagesEnsureSync();});
};
