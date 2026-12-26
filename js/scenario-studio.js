window.PP=window.PP||{};
// Bridge to the legacy classic-script app. No role-switch data survives.
(()=>{
  let mounted=null,pending=null,generation=0;
  const allowed=()=>PP.adminIsGM?.()===true&&PP.state.profile?.role==='gm';
  const visible=()=>!document.getElementById('gm-view')?.classList.contains('hidden');
  PP.scenarioStudioClear=()=>{generation++;pending=null;mounted?.dispose();mounted=null;const host=document.getElementById('studio-scenario-host');host?.replaceChildren();document.getElementById('studio-scenario-panel')?.classList.add('hidden')};
  PP.scenarioStudioRefresh=()=>{
    const panel=document.getElementById('studio-scenario-panel'),host=document.getElementById('studio-scenario-host');if(!panel||!host)return;
    if(!allowed()){PP.scenarioStudioClear();return}
    if(!visible())return;
    panel.classList.remove('hidden');if(mounted||pending)return;
    const token=generation,route=PP.authRouteVersion;host.textContent='Préparation de l’atelier local…';
    pending=import('./scenario/scenario-studio.mjs').then(async ({mountScenarioStudio})=>{const {createScenarioPersistence}=await import('./scenario/scenario-persistence.mjs');if(token!==generation||route!==PP.authRouteVersion||!allowed())return;const guarded=()=>token===generation&&route===PP.authRouteVersion&&allowed();mounted=mountScenarioStudio(host,{canUse:guarded,persistence:PP.state.mode==='live'?createScenarioPersistence(PP.state.supabase):null,onPrepared:async()=>{if(guarded())await PP.refreshAllData()}})}).catch(()=>{if(token===generation&&allowed())host.textContent='Atelier local indisponible. Rechargez la page.'}).finally(()=>{if(token===generation)pending=null});
  };
})();
// Read-only participant projection. The database RLS is authoritative; never read scenarios.config.
(()=>{
  let stamp=0,key=null,flight=null,last=0;
  const get=()=>document.getElementById('team-scenario-projection');
  PP.scenarioProjectionClear=()=>{stamp++;key=null;flight=null;last=0;const box=get();if(box){box.replaceChildren();box.classList.add('hidden')}};
  const valid=()=>PP.state.mode==='live'&&['gm','team','candide'].includes(PP.state.profile?.role)&&PP.state.profile?.active!==false&&PP.state.activeSession?.id;
  PP.scenarioProjectionRefresh=()=>{
    const box=get();if(!box)return;
    if(!valid()){PP.scenarioProjectionClear();return}
    const sessionId=PP.state.activeSession.id,next=[PP.authRouteVersion,PP.state.profile.role,sessionId].join(':');
    if(key!==next){PP.scenarioProjectionClear();key=next}
    if(flight||Date.now()-last<30000)return;
    const token=stamp;last=Date.now();
    const current=()=>stamp===token&&key===next&&valid()&&PP.state.activeSession.id===sessionId&&next===[PP.authRouteVersion,PP.state.profile.role,sessionId].join(':');
    const node=(tag,t)=>{const n=document.createElement(tag);n.textContent=t;return n};
    flight=Promise.resolve().then(()=>PP.state.supabase.from('pp_session_scenario_projection').select('public_config').eq('session_id',sessionId).maybeSingle()).then(({data,error})=>{
      if(!current())return;box.replaceChildren();box.classList.add('hidden');if(error||!data?.public_config)return;
      const p=data.public_config;box.append(node('h3',String(p.title||'Scénario')),node('p','Préparation du scénario • lecture seule. La partie n’est pas encore lancée.'));
      for(const [title,values] of [['Objectifs',p.objectives],['Contraintes',p.constraints],['Phases',p.phases?.map(x=>x.title+(x.durationMinutes?` · ${x.durationMinutes} min (indicatif)`:''))],['Indicateurs',p.indicators?.map(x=>x.title+(x.unit?' ('+x.unit+')':''))]]){if(!Array.isArray(values)||!values.length)continue;const list=document.createElement('ul');for(const v of values)list.append(node('li',String(v)));box.append(node('h4',title),list)}box.classList.remove('hidden');
    }).catch(()=>{if(current()){box.replaceChildren();box.classList.add('hidden')}}).finally(()=>{if(stamp===token)flight=null});
  };
})();
