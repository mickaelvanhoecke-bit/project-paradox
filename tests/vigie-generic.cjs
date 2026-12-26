const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const root=path.join(__dirname,'..');
const base=process.env.PP_BASE||root;
const w=new JSDOM(fs.readFileSync(path.join(base,'index.html'),'utf8'),{url:'https://test.invalid/',runScripts:'outside-only'}).window,d=w.document;
let network=0;
w.fetch=()=>{network++;throw Error('Network forbidden')};
w.XMLHttpRequest=function(){network++;throw Error('Network forbidden')};
w.PP={authRouteVersion:1,state:{mode:'live',user:{id:'user-a'},profile:{role:'team',active:true,team_id:'a'},activeSession:{id:'s1'},selectedTeamId:'a',teams:[{id:'a',name:'Alpha',session_id:'s1'},{id:'b',name:'Beta',session_id:'s1'},{id:'c',name:'OTHER-SESSION',session_id:'s2'}]}};
for(const file of [path.join(base,'js/vigie-local.js'),path.join(root,'js/vigie-generic.js')])w.eval(fs.readFileSync(file,'utf8'));
const PP=w.PP,api=PP.genericVigie,team=d.getElementById('team-generic-engine'),gm=d.getElementById('gm-generic-engine'),print=d.getElementById('pdf-print-area');
let count=0;const pass=label=>{count++;console.log('PASS',label)};
let current={view:'team',role:'team',route:1,session:'s1',team:'a'};
const snap={
 projection:{title:'Exposition fictive',phases:[{id:'1',title:'Préparer'},{id:'2',title:'Ouvrir'}],objectives:['Accueillir les visiteurs'],constraints:['Respecter le voisinage'],indicators:[{id:'capacity',title:'Visiteurs attendus',unit:'personnes',target:999999,description:'PRIVATE-CONFIG-SENTINEL'},{id:'quality',title:'Satisfaction',unit:'points'}],context:'PRIVATE-CONTEXT'},
 runtime:{session_id:'s1',phase_index:1,status:'running',revision:2},
 values:[{session_id:'s1',team_id:'a',indicator_id:'capacity',value:'40',threshold_state:'unmet'},{session_id:'s1',team_id:'a',indicator_id:'quality',value:8,threshold_state:'met'},{session_id:'s1',team_id:'b',indicator_id:'capacity',value:707070,threshold_state:'unmet'},{session_id:'s2',team_id:'a',indicator_id:'capacity',value:808080,threshold_state:'unmet'}],
 events:[{session_id:'s1',phase_index:1,title:'Événement public',description:'Revealed'},{session_id:'s1',phase_index:2,title:'PRIVATE-FUTURE-EVENT',description:'Future sentinel'}]
};
const choice=d.createElement('textarea');choice.value='Organiser une réunion de concertation pour informer les parties prenantes';team.append(choice);
const stateBefore=JSON.stringify(PP.state),snapBefore=JSON.stringify(snap);
let panel=api.mountCoach(team,{snapshot:snap,context:current,readDecision:()=>choice.value});
assert(panel);assert.equal(panel.element.querySelectorAll('textarea').length,0);panel.analyze();
assert.match(panel.element.textContent,/Parties prenantes/);assert.match(panel.element.textContent,/Visiteurs attendus/);assert.match(panel.element.textContent,/40 personnes/);
assert.match(panel.element.textContent,/objectif publié/);assert.match(panel.element.textContent,/contrainte publiée/);assert.match(panel.element.textContent,/événement déjà révélé/);
for(const forbidden of ['707070','808080','999999','PRIVATE','Budget final','Carbone','Cannibalisation'])assert(!panel.element.textContent.includes(forbidden));
assert.equal(JSON.stringify(PP.state),stateBefore);assert.equal(JSON.stringify(snap),snapBefore);assert.equal(network,0);pass('Generic real-index coaching uses classifier + visible scenario, statuses, units and current phase; no private/other-team data, no mutation');
choice.value='xylophone azerty inconnu';panel.clear();assert.equal(panel.element.querySelector('.vigie-result').textContent,'');panel.analyze();assert.match(panel.element.textContent,/Thème non reconnu/);
choice.value='';panel.analyze();assert.match(panel.element.textContent,/Renseignez/);pass('Unknown theme explicit fallback and blank decision / editing control');
choice.value='<img src=x onerror=alert(1)> qualité';panel.analyze();assert.equal(panel.element.querySelectorAll('img,script').length,0);assert(!panel.element.textContent.includes('<img'));
snap.projection.indicators[0].title='<script>neverExecute()</script>';panel.analyze();assert.equal(panel.element.querySelectorAll('script').length,0);snap.projection.indicators[0].title='Visiteurs attendus';pass('Untrusted decision and configured indicator text do not become HTML');
PP.state.selectedTeamId='b';panel.analyze();assert.equal(panel.element.querySelector('.vigie-result').textContent,'');assert.equal(api.mountCoach(team,{snapshot:snap,context:current}),null);
PP.state.selectedTeamId='a';PP.authRouteVersion++;assert.equal(api.mountCoach(team,{snapshot:snap,context:current}),null);
PP.state.profile={role:'candide'};assert.equal(api.mountCoach(team,{snapshot:snap,context:{...current,role:'candide',route:2}}),null);
PP.state.profile={role:'team',team_id:'a',active:false};assert.equal(api.mountCoach(team,{snapshot:snap,context:{...current,route:2}}),null);
PP.state.profile={role:'team',team_id:'a',active:true};PP.state.user=null;assert.equal(api.mountCoach(team,{snapshot:snap,context:{...current,route:2}}),null);pass('Stale route, mismatched team, Candide, suspended and logged-out users denied');
PP.state.user={id:'user-a'};current={...current,route:2};panel.dispose();
const different={projection:{title:'Projet industriel fictif',phases:[{title:'Audit'},{title:'Recette'},{title:'Lancement'}],objectives:[],constraints:[],indicators:[{id:'machine',title:'Disponibilité machine',unit:'h'},{id:'defect',title:'Défauts relevés',unit:''}]},runtime:{session_id:'s1',phase_index:2,status:'running'},values:[{session_id:'s1',team_id:'a',indicator_id:'machine',value:10,threshold_state:'unmet'},{session_id:'s1',team_id:'a',indicator_id:'defect',value:2,threshold_state:'met'}],events:[]};
panel=api.mountCoach(team,{snapshot:different,context:current});
assert(panel);panel.element.querySelector('textarea').value='xylophone azerty inconnu';panel.analyze();assert.match(panel.element.textContent,/Disponibilité machine/);assert(!panel.element.textContent.includes('Visiteurs attendus'));assert(!panel.element.textContent.includes('objectif publié'));panel.dispose();assert.equal(panel.element.isConnected,false);
assert.equal(api.mountCoach(team,{snapshot:{...different,runtime:{...different.runtime,status:'finished'}},context:current}),null);
pass('Second configuration has distinct labels and units; fallback textarea, dispose and finished guard');
PP.state.profile={role:'gm',active:true};PP.state.user={id:'gm'};PP.authRouteVersion=3;current={view:'gm',role:'gm',route:3,session:'s1',team:null};snap.runtime.status='finished';snap.runtime.phase_index=2;
const row=(id,session_id,team_id,phase_index,status,decision_text,extra={})=>({id,session_id,team_id,phase_index,status,decision_text,...extra});
const rows=[row('a','s1','a',1,'accepted','réduire les coûts et le budget',{feedback:'SECRET-GM-FEEDBACK',effects:{secret:'SECRET-EFFECTS'}}),
 row('a','s1','a',1,'accepted','duplicate'),row('b','s1','a',2,'rejected','repousser la date de livraison'),
 row('c','s1','b',1,'pending','xylophone azerty inconnu'),row('x','s2','a',1,'accepted','SECRET-FOREIGN-SESSION'),
 row('y','s1','c',1,'accepted','SECRET-FOREIGN-TEAM'),row('z','s1','a',3,'accepted','SECRET-FUTURE'),row('w','s1','a',1,'hidden','SECRET-BAD-STATUS')];
let info=api.debriefData(snap,current,PP.state.teams,rows);
assert.equal(info.length,2);assert.equal(info[0].submitted,2);assert.equal(info[0].recognized,2);assert.deepEqual(JSON.parse(JSON.stringify(info[0].statuses)),{pending:0,accepted:1,rejected:1});
assert.equal(info[0].phases.length,2);assert.equal(info[1].submitted,1);assert.equal(info[1].recognized,0);assert.equal(info[1].indicators[0].value,707070);
assert(!JSON.stringify(info).includes('SECRET'));assert(!JSON.stringify(info).includes('OTHER-SESSION'));assert(!JSON.stringify(info).includes('999999'));pass('GM debrief scopes session, roster, phase, statuses, deduplicates, excludes raw decisions, private feedback and effects');
const cap=Array.from({length:110},(_,i)=>row('cap'+i,'s1','a',1,'accepted','Budget dépassé'));
info=api.debriefData(snap,current,PP.state.teams,cap);assert.equal(info[0].submitted,110);assert.equal(info[0].reviewed,100);assert.equal(info[0].recognized,100);
assert.match(api.buildDebrief(snap,current,PP.state.teams,cap).textContent,/100 plus récentes/);pass('Large journals bounded to 100 text classifications per team and counted transparently');
const view=api.mountDebrief(gm,{snapshot:snap,context:current,teams:PP.state.teams,decisions:rows});
assert(view);assert.match(view.textContent,/Aucune causalité/);assert.match(view.textContent,/seuil respecté/);assert(!view.textContent.includes('SECRET'));let prints=0;w.print=()=>{prints++};view.querySelector('button').click();
assert.equal(prints,1);assert.match(print.textContent,/Bilan Maître du Jeu/);assert.match(print.textContent,/Exposition fictive/);assert(!print.querySelector('button'));assert(!print.textContent.includes('SECRET'));
w.dispatchEvent(new w.Event('afterprint'));assert.equal(print.textContent,'');view.querySelector('button').click();assert.equal(prints,2);assert(print.textContent);api.reset();assert.equal(print.textContent,'');
PP.state.profile={role:'candide'};assert.equal(api.buildDebrief(snap,current,PP.state.teams,rows),null);assert.equal(api.mountDebrief(gm,{snapshot:snap,context:current,teams:PP.state.teams,decisions:rows}),null);view.querySelector('button').click();assert.equal(prints,2);assert.equal(network,0);pass('Actual print-area GM-only export, print cleanup/reset, stale role cannot reprint, no network');
console.log(count+' generic Vigie controls passed.');w.close();
