const {JSDOM}=require('jsdom'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const w=new JSDOM('<div></div>',{runScripts:'outside-only',pretendToBeVisual:true,url:'https://test.invalid'}).window;
 w.eval(fs.readFileSync(path.join(__dirname,'../js/persistent-notifications.js'),'utf8'));
 const id=i=>'10000000-0000-0000-0000-00000000000'+i, t=id(3),actor=id(1), session=id(2);
 let rows=[{id:id(4),recipient_id:actor,recipient_role:'team',recipient_team_id:t,session_id:session,team_id:t,kind:'message',event_code:'message_received',created_at:'2026-12-25T18:00:00Z',is_read:false,dismissed:false,body:'private payload malicious'}];
 rows.push({...rows[0],id:id(5),recipient_id:id(6)});rows.push({...rows[0],id:id(7),team_id:id(8)});
 let fail=false,delay=null,updates=0,queries=0,removed=0,live=true,handlers=[],statuses=[];
 const sb={from(table){
  assert.equal(table,'pp_notifications');let isUpdate=false,ids,values, filters={};
  const builder={select(){return builder},eq(k,v){filters[k]=v;return builder},or(){return builder},order(){return builder},limit(n){assert.equal(n,100);return builder},in(k,v){assert.equal(k,'id');ids=v;return builder},update(v){isUpdate=true;values=v;return builder},then(resolve,reject){
   const go=async()=>{if(delay)await delay;if(fail)return{error:Error('network')};if(isUpdate){updates++;const data=[];for(const row of rows)if(ids.includes(row.id)&&Object.entries(filters).every(([k,v])=>row[k]===v)){Object.assign(row,values);data.push({id:row.id})}return{data}}queries++;return{data:rows.filter(r=>!r.dismissed).map(x=>({...x}))}};
   return go().then(resolve,reject);
  }};return builder;
 },channel(){return{on(e,f,fn){assert.equal(f.filter,'recipient_id=eq.'+actor);handlers.push(fn);return this},subscribe(fn){fn('SUBSCRIBED');return this}}},removeChannel(){removed++;return Promise.resolve()}};
 const ctx={actorId:actor,sessionId:session,selectedTeam:t,role:'team',allowed:new Map([[t,{name:'Alpha'}]])};
 const store=w.PPPersistentNotifications.create({scope:'test',ctx,sb,isCurrent:()=>live,onStatus:x=>statuses.push(x),window:w});
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 store.start();await wait(30);
 assert.equal(store.snapshot().length,1);assert.equal(store.unread(),1);assert(!JSON.stringify(store.snapshot()).includes('malicious'));console.log('PASS client scope and generic event content');
 await store.markRead(id(4));await wait(420);assert.equal(store.unread(),0);assert.equal(updates,1);console.log('PASS read confirmed then fetched');
 await store.dismiss(id(4));await wait(420);assert.equal(store.snapshot().length,0);console.log('PASS dismiss confirmed persistent');
 rows[0].dismissed=false;rows[0].is_read=false;handlers[0]({new:{id:'evil',body:'INJECT'}});await wait(400);assert.equal(store.unread(),1);assert(!JSON.stringify(store.snapshot()).includes('INJECT'));console.log('PASS Realtime payload is only an invalidation hint');
 fail=true;await store.refresh();assert.equal(store.snapshot().length,0);assert(statuses.at(-1).includes('indisponible'));console.log('PASS fail closed on network loss');
 fail=false;w.dispatchEvent(new w.Event('online'));await wait(410);assert.equal(store.unread(),1);console.log('PASS online fallback re-fetches');
 let resolve;delay=new Promise(r=>resolve=r);const task=store.refresh();store.destroy();live=false;resolve();await task;assert.equal(store.snapshot().length,0);assert.equal(removed,1);assert(queries>0);console.log('PASS route teardown discards late results and removes Realtime channel');
 // Exercise the real app's route hooks and rendered notification centre with the flag enabled.
 live=true;rows[0].dismissed=false;rows[0].is_read=false;delay=null;
 w.document.body.innerHTML='<div id="login-screen" hidden></div><div id="gm-view" hidden></div><div id="team-view"></div><aside id="pp-notification-host" hidden></aside>';
 const ss={id:session,current_phase:2};
 w.PP={CONFIG:{PERSISTENT_NOTIFICATIONS:true},state:{supabase:sb,mode:"live",user:{id:actor},profile:{role:"team",active:true,team_id:t},activeSession:ss,sessions:[ss],teams:[{id:t,session_id:session,name:"Alpha"}],selectedTeamId:t}};
 for(const file of ["notification-center","app-notifications"])w.eval(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'));
 w.PP.notificationObserveSnapshot();await wait(30);
 const host=w.document.getElementById("pp-notification-host");
 assert.equal(host.querySelector(".ppn-count").textContent,"1");assert(host.textContent.includes("Historique synchronisé"));assert(!host.textContent.includes("Fictif"));
 w.PP.state.profile.active=false;w.PP.notificationOnRender();assert(host.hidden);assert.equal(host.childElementCount,0);assert.equal(removed,2);console.log("PASS actual app live flag, persisted inbox rendering and suspension cleanup");
 w.close();
})().catch(err=>{console.error(err);process.exit(1)});
