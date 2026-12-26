const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite');
(async()=>{
 const db=new PGlite(),q=(s,a=[])=>db.query(s,a),rows=async(s,a)=>(await q(s,a)).rows;
 const gm='10000000-0000-0000-0000-000000000001',uid=i=>'11000000-0000-0000-0000-'+String(i).padStart(12,'0');let seq=0;const req=()=> '96000000-0000-0000-0000-'+String(++seq).padStart(12,'0');
 const role=async(r,id='',mail='')=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.email',$2,false)",[id,mail]);await db.exec('SET ROLE '+r)};
 const asGM=()=>role('authenticated',gm,'gm@demo.invalid');
 await db.exec(fs.readFileSync(path.join(__dirname,'fixtures/schema-fixture.sql'),'utf8'));
 for(const f of fs.readdirSync(path.join(__dirname,'fixtures')).filter(f=>f.startsWith('2026')).sort())await db.exec(fs.readFileSync(path.join(__dirname,'fixtures',f),'utf8'));
 await db.exec('CREATE PUBLICATION supabase_realtime');
 for(const f of ['atomic-arbitrage.sql','scenario-versions.sql','persistent-notifications.sql','generic-engine.sql','generic-decisions.sql','generic-timer.sql','generic-notifications.sql','generic-decision-notifications.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/patches',f),'utf8'));
 const command='SELECT pp_generic_command($1,$2,$3,$4,NULL,NULL,NULL) result',submit='SELECT pp_generic_submit_decision($1,$2,$3,$4,$5) result',review='SELECT pp_generic_review_decision($1,$2,$3,$4,$5,$6,$7::jsonb) result',timer='SELECT pp_generic_timer($1,$2,$3,$4,$5) result';
 for(const [caseIndex,sizes] of [[1,[3,3,3,3,3,3,3,3,3,4,4]],[2,[5,5,5,5,5,5,5]]]){
  const slug=caseIndex===1?'funds':'attendees',unit=caseIndex===1?'EUR':'personnes';
  const config={schemaVersion:'1.0',title:'Fictif recette '+caseIndex,context:'PRIVATE',objectives:['Public'],constraints:[],phases:['Cadrage','Planification','Crise','Clôture'].map((title,i)=>({id:'p'+i,title,description:'PRIVATE'})),indicators:[{id:slug,title:slug,unit,initialValue:100,target:50,direction:'min',description:'PRIVATE'}],events:Array.from({length:4},(_,i)=>({id:'e'+i,title:'Choc '+i,description:'PUBLIC '+i,phaseId:'p'+i}))};
  await asGM();const saved=(await rows('SELECT pp_save_scenario_version(NULL,0,$1,$2::jsonb) result',[req(),JSON.stringify(config)]))[0].result;const proj=(await rows('SELECT pp_scenario_public($1::jsonb) result',[JSON.stringify(config)]))[0].result;
  const s=(await rows('SELECT pp_prepare_scenario_session($1,$2::jsonb,$3,100000,$4,$5) result',[saved.versionId,JSON.stringify(proj),config.title,sizes.length,req()]))[0].result;
  const teams=await rows('SELECT id FROM teams WHERE session_id=$1 ORDER BY name,id',[s]);await db.exec('RESET ROLE');
  const accounts=teams.map((t,i)=>({t:t.id,id:uid(caseIndex*100+i),mail:'synthetic-'+caseIndex+'-'+i+'@demo.invalid',students:sizes[i]}));
  for(const a of accounts)await q('INSERT INTO auth.users(id,email) VALUES($1,$2)',[a.id,a.mail]);
  await role('service_role');for(const a of accounts)await q('SELECT pp_bind_team_account($1,$2,$3)',[a.id,a.t,a.mail]);
  await asGM();let rev=(await rows(command,[s,req(),0,'start']))[0].result.revision,reviewed=0;
  for(let phase=1;phase<=4;phase++){
   rev=(await rows(timer,[s,req(),rev,'start',120]))[0].result.revision;
   let decisions=[];
   for(const a of accounts){await role('authenticated',a.id,a.mail);
    const snap=(await rows('SELECT pp_generic_snapshot($1) result',[s]))[0].result;
    assert.equal(snap.runtime.phase_index,phase);assert.equal(snap.events.length,phase);assert.equal(snap.values.length,1);assert.equal(snap.values[0].team_id,a.t);assert.equal(snap.projection.indicators[0].unit,unit);assert.ok(snap.runtime.timer_ends_at);
    for(let i=0;i<a.students;i++){const id=req();const message='Fictive-'+caseIndex+'-'+phase+'-'+i;await q(submit,[s,id,phase,'e'+(phase-1),message]);decisions.push({id,message})}
   }
   assert.equal(decisions.length,35);await asGM();
   const pending=(await rows("SELECT count(*)::int n FROM pp_generic_decisions WHERE session_id=$1 AND phase_index=$2 AND status='pending'",[s,phase]))[0].n;assert.equal(pending,35);
   for(const dec of decisions){const request=req();const args=[s,dec.id,request,rev,true,'FICTIVE_FEEDBACK',JSON.stringify({[slug]:1})];const result=(await rows(review,args))[0].result;assert.equal(result.revision,rev+1);if(reviewed===0)assert.equal((await rows(review,args))[0].result.replayed,true);rev++;reviewed++}
   rev=(await rows(timer,[s,req(),rev,'pause',null]))[0].result.revision;
   rev=(await rows(command,[s,req(),rev,phase===4?'finish':'advance']))[0].result.revision;
  }
  assert.equal(reviewed,140);for(const a of accounts){await role('authenticated',a.id,a.mail);
   const snap=(await rows('SELECT pp_generic_snapshot($1) result',[s]))[0].result;
   assert.equal(snap.runtime.status,'finished');assert.equal(snap.runtime.timer_ends_at,null);assert.equal(snap.decisions.length,4*a.students);assert.ok(snap.decisions.every(x=>x.team_id===a.t&&x.status==='accepted'));assert.equal(Number(snap.values[0].value),100+4*a.students);
   const notes=await rows('SELECT * FROM pp_notifications');assert.equal(notes.filter(n=>n.event_code==='arbitrage_validated').length,a.students*4);assert.ok(notes.every(n=>n.session_id===s));assert.ok(!JSON.stringify(notes).includes('FICTIVE_FEEDBACK'));
  }
  console.log('PASS 35 alternants simulés, '+sizes.length+' comptes équipe partagés, 4 phases, 140 décisions + arbitrages atomiques, minuteur et notifications, isolation et compteurs');
 }
 await db.close();console.log('2 parcours locaux séquentiels intégrés réussis, aucune connexion concurrente distante.');
})().catch(e=>{console.error(e);process.exit(1)});
