const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
(async()=>{
 const root=path.join(__dirname,".."),dom=new JSDOM(fs.readFileSync(path.join(root,"index.html"),"utf8"),{url:"https://test.invalid/",runScripts:"outside-only"}),w=dom.window,d=w.document;
 await new Promise(r=>d.readyState==="loading"?d.addEventListener("DOMContentLoaded",r,{once:true}):r());
 let externalCalls=0,systemPrompts=0;
 w.confirm=()=>true;
 const initialSb={auth:{getSession:async()=>({data:{session:null}}),signOut:async()=>{const h=d.getElementById("pp-notification-host");assert.equal(h.hidden,true);assert.equal(h.childElementCount,0)}}};w.supabase={createClient:()=>initialSb};
 class ForbiddenNotification{static permission="default";static requestPermission(){systemPrompts++;throw Error("unexpected permission")}constructor(){throw Error("unexpected native notification")}}
 Object.defineProperty(w,"isSecureContext",{value:true});w.Notification=ForbiddenNotification;
 for(const f of ["config","admin","users","messages","studio","gm","equipe","notification-center","app-notifications","app"])w.eval(fs.readFileSync(path.join(root,"js",f+".js"),"utf8"));
 d.dispatchEvent(new w.Event("DOMContentLoaded"));
 const PP=w.PP,q=id=>d.getElementById(id);const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));};
 const host=q("pp-notification-host"),count=()=>Number(host.querySelector(".ppn-count")?.textContent||0),content=()=>host.textContent,click=s=>host.querySelector(s).click();
 const row=(id,sessionId,teamId,extra={})=>({id,session_id:sessionId,team_id:teamId,created_at:"2026-12-25T13:00:00Z",...extra});
 let checks=0;const pass=label=>{checks++;console.log("PASS:",label)};
 assert(host.hidden);assert.equal(systemPrompts,0);
 q("btn-demo-gm").click();await settle();
 assert.equal(host.hidden,false);assert.equal(count(),0);assert(content().includes("Mode Démo isolé"));assert(!host.querySelector(".ppn-system"));pass("Démo : centre isolé, sans alerte historique ni permission système");
 // Actual GM demo phase control -> existing app mutation/render -> notification.
 q("gm-phase-pills").querySelector('[data-phase="2"]').click();await settle();
 assert.equal(count(),1);assert(content().includes("Phase 2 active"));assert(host.querySelector(".ppn-demo-label"));
 PP.renderGM();assert.equal(count(),1);pass("Phase démo observée une seule fois après action réelle");
 click(".ppn-bell");click(".ppn-item-actions button");assert.equal(host.querySelector(".ppn-panel").hidden,false);assert.equal(count(),0);
 q("btn-switch-to-team").click();await settle();assert.equal(count(),0);assert(!content().includes("Phase 2 active"));pass("Aperçu équipe GM efface le contexte GM précédent");
 q("team-switcher-select").value=PP.state.teams[1].id;q("team-switcher-select").dispatchEvent(new w.Event("change"));assert.equal(count(),0);
 q("btn-demo-candide").click();await settle();
 assert.equal(count(),0);assert(content().includes("Mode Démo isolé"));pass("Changement rôle / équipe efface les notifications");
 // Switch to a live, validated context without touching a real service.
 PP.notificationReset();PP.state.mode="live";PP.state.user={id:"candide-1"};PP.state.profile={role:"candide",active:true};
 PP.state.supabase={from(){externalCalls++;throw Error("unexpected request")},channel(){externalCalls++;throw Error("unexpected subscription")}};
 const sid="session-1",tid="team-a",other="team-b";
 const session={id:sid,name:"Promotion",status:"running",current_phase:1};
 PP.state.sessions=[session];PP.state.activeSession=session;PP.state.teams=[{id:tid,session_id:sid,name:"Alpha"},{id:other,session_id:sid,name:"Bêta"}];PP.state.selectedTeamId=tid;
 PP.state.paradoxes=[row("old-crise",sid,tid,{status:"open",title:"Historique"})];
 PP.state.observations=[row("old-decision",sid,tid,{content:"[ARBITRAGE • AUDIT] ancienne décision",author_id:"team-user"})];
 let reads=[];let failTable=null;
 const serverRows={sessions:PP.state.sessions,teams:PP.state.teams,paradoxes:PP.state.paradoxes,observations:PP.state.observations};
 const snapshotSb={from(table){const query={select(){return this},eq(){return this},order(){return this},then(resolve,reject){reads.push(table);return Promise.resolve({data:serverRows[table],error:failTable===table?{message:"fictif"}:null}).then(resolve,reject)}};return query;}};
 PP.state.supabase=snapshotSb;await PP.refreshAllData();assert.deepEqual(reads.sort(),["observations","paradoxes","sessions","teams"]);assert.equal(count(),0);assert(!content().includes("Historique"));assert(!content().includes("Fictif"));pass("Live : vrai chemin snapshot de l’application, seulement ses 4 lectures existantes, historique initial silencieux");
 reads=[];failTable="teams";await assert.rejects(PP.refreshAllData());assert(host.hidden);assert.equal(host.childElementCount,0);failTable=null;
 await PP.refreshAllData();assert(!host.hidden);assert.equal(count(),0);pass("Snapshot en erreur : purge préventive, reprise sans historique ni effet métier");
 PP.state.supabase={from(){externalCalls++;throw Error("unexpected request")},channel(){externalCalls++;throw Error("unexpected subscription")}};
 PP.state.activeSession.current_phase=4;PP.notificationOnRender();assert.equal(count(),0);
 PP.state.activeSession.current_phase=2;PP.notificationObserveSnapshot();assert.equal(count(),1);assert(content().includes("Phase 2 active"));assert(!content().includes("Phase 4 active"));pass("Le rendu optimiste live n'émet rien ; snapshot confirmé seulement");
 const hostile="<img src=x onerror=alert(1)>";PP.state.paradoxes.push(row("new-crise",sid,tid,{status:"open",title:hostile}),row("foreign-team-crise",sid,other,{status:"open",title:"BETA_SECRET"}),row("foreign-session-crise","session-other",tid,{status:"open",title:"FOREIGN_SECRET"}));
 PP.state.observations.push(row("good-feedback",sid,tid,{content:"[FEEDBACK GM • VALIDÉ] Texte privé non copié",author_id:"gm-user",created_at:"2026-12-25T13:01:00Z"}),row("bad-note",sid,tid,{content:"NOTE PRIVEE INTERNE SECRET",author_id:"gm-user",created_at:"2026-12-25T13:01:00Z"}),row("bad-config",sid,tid,{content:"[SYS_CONFIG] SECRET",author_id:"gm-user",created_at:"2026-12-25T13:01:00Z"}),row("bad-team",sid,other,{content:"[ARBITRAGE • AUDIT] BETA_SECRET",author_id:"other-user",created_at:"2026-12-25T13:01:00Z"}),row("bad-session","session-other",tid,{content:"[FEEDBACK GM • VALIDÉ] FOREIGN_SECRET",author_id:"gm-user",created_at:"2026-12-25T13:01:00Z"}));
 PP.notificationObserveSnapshot();assert.equal(count(),3);assert(content().includes(hostile));assert(!host.querySelector("img"));assert(content().includes("Arbitrage validé"));assert(!content().includes("Texte privé"));assert(!content().includes("SECRET"));
 PP.notificationObserveSnapshot();assert.equal(count(),3);pass("Crise/decision après snapshot, équipe et promotion strictement isolées, notes privées et config exclues, XSS échappé, dédup");
 // Observe messages only from existing recent loader scope, not from stale runtime.
 let m={key:"live:session1:alpha",session:{id:sid},team:{id:tid}};
 PP.messageRuntime=m;PP.messageContext=()=>({key:m.key,team:m.team});
 const message=(id,teamId,date,extra={})=>({id,team_id:teamId,author_id:"gm-user",author_role:"gm",body:"MESSAGE_CONFIDENTIEL",created_at:date,...extra});
 const a=message("m-old",tid,"2026-12-25T13:00:00Z");
 PP.notificationObserveMessages(m,[a]);assert.equal(count(),3);
 const b=message("m-new",tid,"2026-12-25T13:02:00Z"),bad=message("m-beta",other,"2026-12-25T13:03:00Z"),own=message("m-own",tid,"2026-12-25T13:03:00Z",{author_id:"candide-1",author_role:"candide"}),older=message("m-history",tid,"2026-12-24T13:00:00Z");
 PP.notificationObserveMessages(m,[a,b,bad,own,older]);assert.equal(count(),4);assert(!content().includes("MESSAGE_CONFIDENTIEL"));
 PP.notificationObserveMessages(m,[a,b]);assert.equal(count(),4);
 PP.notificationObserveMessages({...m},[message("m-stale",tid,"2026-12-25T13:04:00Z")]);assert.equal(count(),4);
 pass("Message : première page silencieuse, nouveaux messages actuels uniquement, doublons/ancien/autre équipe/auteur courant/stale refusés");
 // Actual existing message loader receives the team_id field, reads current page and
 // calls adapter after success. No notification-specific read is allowed.
 Object.assign(m,{view:"team",rows:[a,b],loading:false,pending:false,historyEpoch:0,hasOlder:false,signature:null});
 let page=[a,b,message("m-loader-success",tid,"2026-12-25T13:06:00Z")],messageReads=0;
 PP.state.supabase={from(table){assert.equal(table,"team_messages");messageReads++;return{select(fields){assert(fields.includes("team_id"));return this},eq(key,value){assert.equal(key,"team_id");assert.equal(value,tid);return this},order(){return this},limit(){return Promise.resolve({data:page,error:null})}}}};
 await PP.messageLoad();assert.equal(messageReads,1);assert.equal(count(),5);assert(!content().includes("MESSAGE_CONFIDENTIEL"));pass("Vrai chargeur de message : une seule requête existante, déclenchement notification après réponse");
 PP.state.supabase={from(){externalCalls++;throw Error("unexpected request")},channel(){externalCalls++;throw Error("unexpected subscription")}};
 // Suspension/error path purges thread notifications, selected team switch resets all.
 PP.notificationMessageUnavailable(m);assert.equal(count(),3);assert(!content().includes("Nouveau message"));
 PP.state.selectedTeamId=other;PP.notificationOnRender();assert.equal(count(),0);assert(!content().includes(hostile));
 PP.notificationObserveMessages(m,[message("m-stale-after-team",tid,"2026-12-25T13:05:00Z")]);assert.equal(count(),0);
 assert.equal(host.hidden,false);pass("Échec fil purge messages, changement équipe annule le contexte et réponses tardives");
 // Automatic server-selected session context change and no data leak.
 const sid2="session-2",tid2="team-c",s2={id:sid2,name:"Autre promotion",current_phase:1,status:"running"};
 PP.state.sessions=[s2];PP.state.activeSession=s2;PP.state.teams=[{id:tid2,session_id:sid2,name:"Gamma"}];PP.state.selectedTeamId=tid2;PP.state.paradoxes=[];PP.state.observations=[];
 PP.notificationObserveSnapshot();assert.equal(count(),0);assert(!content().includes("Alpha"));
 PP.state.profile.active=false;PP.notificationObserveSnapshot();assert(host.hidden);assert.equal(host.childElementCount,0);pass("Nouvelle promotion et accès suspendu effacent tout");
 // Logout reset even before asynchronous signOut.
 PP.state.profile.active=true;PP.notificationObserveSnapshot();assert(!host.hidden);
 PP.state.supabase={auth:{signOut:async()=>{assert.equal(host.hidden,true);assert.equal(host.childElementCount,0)}}};
 d.querySelector("#team-view .btn-logout").click();await settle();assert(host.hidden);assert.equal(systemPrompts,0);assert.equal(externalCalls,0);pass("Déconnexion nettoyée avant signOut ; aucune requête, subscription, push ou permission ajoutée");
 console.log(checks+" contrôles d’intégration notifications réussis");w.close();
})().catch(err=>{console.error(err);process.exit(1)});
