const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
 const root=path.join(__dirname,'..'),dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://test.invalid/',runScripts:'outside-only'}),w=dom.window,d=w.document;
 await new Promise(r=>d.readyState==='loading'?d.addEventListener('DOMContentLoaded',r,{once:true}):r());
 w.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})};
 for(const f of ['config','admin','users','messages','studio','gm','equipe','app'])w.eval(fs.readFileSync(path.join(root,'js',f+'.js'),'utf8'));
 d.dispatchEvent(new w.Event('DOMContentLoaded'));const PP=w.PP,q=id=>d.getElementById(id),settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};
 let n=0;const pass=label=>{console.log('PASS:',label);n++};
 const phase=v=>d.querySelector(`#gm-phase-pills .phase-btn[data-phase="${v}"]`).click();const status=v=>{q('gm-status-select').value=v;q('gm-status-select').dispatchEvent(new w.Event('change',{bubbles:true}));};
 const visiblePhase=()=>Number(d.querySelector('#gm-phase-pills .phase-btn.active')?.dataset.phase);
 const toast=[],calls=[];let refresh=0;PP.enterDemoMode('gm');PP.showToast=(msg,type)=>toast.push({msg,type});
 phase(2);await settle();assert.equal(PP.state.activeSession.current_phase,2);status('paused');await settle();assert.equal(PP.state.activeSession.status,'paused');assert.equal(q('gm-status-select').value,'paused');pass('GM démo : phase et statut passent normalement sans DB');
 PP.state.mode='live';PP.state.user={id:'synthetic-gm'};PP.state.profile={role:'gm'};PP.refreshAllData=async()=>{refresh++};PP.renderGM();
 const sid=PP.state.activeSession.id;
 const stub=resolve=>({from(table){
   assert.equal(table,'sessions');
   return {update(payload){
     calls.push(payload);
     return {eq(column,id){
       assert.equal(column,'id');
       return {select(fields){
         assert.equal(fields,'id,current_phase,status');
         return {single:()=>resolve(payload,id)};
       }};
     }};
   }};
 }});
 toast.length=0;PP.state.supabase=stub(async()=>({error:{message:'outage synthetic'},data:null}));phase(3);await settle();assert.equal(PP.state.activeSession.current_phase,2);assert.equal(visiblePhase(),2);assert(toast.some(t=>t.type==='error'));assert(!toast.some(t=>t.msg.includes('Passage en Phase')));assert.equal(refresh,0);assert.equal(q('gm-status-select').disabled,false);pass('Échec phase : état et activation conservés, erreur visible, aucun faux succès');
 toast.length=0;status('finished');await settle();assert.equal(PP.state.activeSession.status,'paused');assert.equal(q('gm-status-select').value,'paused');assert(toast.some(t=>t.type==='error'));assert(!toast.some(t=>t.msg.includes('Statut session')));assert.equal(refresh,0);pass('Échec statut : sélection restaurée et aucun faux succès');
 toast.length=0;PP.state.supabase=stub(async()=>({data:{id:sid,current_phase:2,status:'paused'},error:null}));phase(3);await settle();assert.equal(PP.state.activeSession.current_phase,2);assert(toast.some(t=>t.type==='error'));assert.equal(refresh,0);pass('Réponse serveur sans changement confirmé : rejet');
 toast.length=0;PP.state.supabase=stub(async()=>({data:{},error:null}));status('running');await settle();assert.equal(PP.state.activeSession.status,'paused');assert(toast.some(t=>t.type==='error'));pass('Réponse sans ligne autorisée : rejet');
 toast.length=0;PP.state.supabase=stub(async()=>{throw Error('network offline')});phase(4);await settle();assert.equal(PP.state.activeSession.current_phase,2);assert(toast.some(t=>t.type==='error'));pass('Exception réseau : aucune mutation locale');
 let release;let gate=new Promise(r=>release=r);toast.length=0;PP.state.supabase=stub(async(payload,id)=>{await gate;return{data:{id,...payload},error:null}});const callsBefore=calls.length;phase(4);await settle();assert.equal(PP.state.activeSession.current_phase,2);assert.equal(visiblePhase(),2);assert.equal(q('gm-status-select').disabled,true);assert.equal(q('gm-status-select').getAttribute('aria-busy'),'true');status('finished');assert.equal(calls.length,callsBefore+1);assert.equal(q('gm-status-select').value,'paused');release();await settle();assert.equal(PP.state.activeSession.current_phase,4);assert.equal(visiblePhase(),4);assert(toast.some(t=>t.msg.includes('Passage en Phase 4')));assert.equal(refresh,1);assert.equal(q('gm-status-select').disabled,false);pass('Retour réseau : confirmation différée, contrôles verrouillés, une écriture et actualisation');
 toast.length=0;PP.state.supabase=stub(async(payload,id)=>({data:{id,...payload},error:null}));status('running');await settle();assert.equal(PP.state.activeSession.status,'running');assert.equal(q('gm-status-select').value,'running');assert(toast.some(t=>t.msg.includes('Statut session : running')));assert.equal(refresh,2);pass('Statut confirmé par la ligne serveur, puis actualisation');
 toast.length=0;PP.refreshAllData=async()=>{throw Error('refresh offline')};phase(3);await settle();assert.equal(PP.state.activeSession.current_phase,3);assert(toast.some(t=>t.msg.includes('Passage en Phase 3')));assert(toast.some(t=>t.msg.includes('actualisation momentanément indisponible')));assert(!toast.some(t=>t.type==='error'));pass('Écriture confirmée, actualisation hors réseau : succès de l’écriture distingué de l’actualisation');
 let release2;let gate2=new Promise(r=>release2=r);toast.length=0;PP.state.supabase=stub(async(payload,id)=>{await gate2;return{data:{id,...payload},error:null}});phase(1);await settle();++PP.authRouteVersion;PP.state.activeSession={id:'new-session',name:'Other',current_phase:2,status:'running'};PP.renderGM();release2();await settle();assert.equal(PP.state.activeSession.id,'new-session');assert.equal(PP.state.activeSession.current_phase,2);assert(!toast.some(t=>t.msg.includes('Passage en Phase')));assert.equal(q('gm-status-select').disabled,false);pass('Changement de promotion/route pendant requête : réponse obsolète ignorée');
 const before=calls.length;PP.state.profile={role:'candide'};assert.equal(await PP.changeSessionControl('status','finished'),false);PP.state.profile={role:'team'};assert.equal(await PP.changeSessionControl('current_phase',4),false);PP.state.profile={role:'gm'};assert.equal(await PP.changeSessionControl('current_phase',9),false);assert.equal(await PP.changeSessionControl('password','secret'),false);assert.equal(calls.length,before);pass('Accès équipe/Candide, valeurs invalides/champs non autorisés : aucune écriture');
 console.log(n+' contrôles session réussis');w.close();
})().catch(err=>{console.error(err);process.exit(1);});
