/* Generic per-phase countdown. No external service, no automatic phase change. */
window.PP=window.PP||{};
(()=>{
 let timer=null,scope='',request=null,busy=false,message='',draft='',epoch=0;
 const el=(t,x,c)=>{const a=document.createElement(t);if(x!==undefined)a.textContent=String(x);if(c)a.className=c;return a};
 const alive=ctx=>PP.state?.mode==='live'&&PP.state.profile?.active!==false&&PP.state.profile?.role===ctx.role&&PP.state.activeSession?.id===ctx.session&&PP.authRouteVersion===ctx.route;
 const key=(ctx,r)=>JSON.stringify([ctx.role,ctx.session,ctx.route,r.phase_index]);
 function clear(){if(timer)clearInterval(timer);timer=null;scope='';request=null;busy=false;message='';draft='';epoch++}
 function mount(root,ctx,snap,refresh){
  if(timer)clearInterval(timer);timer=null;
  const r=snap.runtime;if(!r||!Object.hasOwn(r,'timer_ends_at')||r.status==='finished')return;
  const phase=snap.projection?.phases?.[r.phase_index-1],rawPreset=phase?.durationMinutes;
  const preset=Number.isInteger(rawPreset)&&rawPreset>=1&&rawPreset<=1440?rawPreset:null;
  const next=key(ctx,r);if(next!==scope){clear();scope=next;if(preset!==null)draft=String(preset)}
  const section=el('section',undefined,'pp-generic-timer pp-generic-card'),clock=el('strong',undefined,'pp-generic-value');
  clock.setAttribute('aria-label','Chronomètre de la phase');section.append(el('h3','Chronomètre de la phase'),clock);
  const draw=()=>{if(!alive(ctx)){if(timer)clearInterval(timer);timer=null;return}const running=!!r.timer_ends_at;let sec=running?Math.max(0,Math.ceil((Date.parse(r.timer_ends_at)-Date.now())/1000)):r.timer_remaining_seconds;
   if(sec===null||!Number.isFinite(sec))clock.textContent='Non configuré';else clock.textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')+(sec===0?' · Temps écoulé':!running?' · En pause':'');
  };draw();if(r.timer_ends_at)timer=setInterval(draw,1000);
  if(preset!==null)section.append(el('p',`Durée prévue : ${preset} min (indicative).`,'muted-text'));
  section.append(el('p','Le temps est indicatif : le Maître du Jeu décide du passage à la phase suivante.','muted-text'));
  if(ctx.role==='gm'&&ctx.view==='gm'){
   const input=el('input');input.type='number';input.min='1';input.max='1440';input.step='1';input.value=draft;input.placeholder='Durée (minutes)';input.setAttribute('aria-label','Durée en minutes');input.oninput=()=>draft=input.value;
   const msg=el('p',message,'muted-text');msg.setAttribute('role','status');const controls=[];
   const run=async(action)=>{
    if(!alive(ctx)||busy)return;let duration=null;if(action==='start'){const min=Number(input.value);if(!Number.isInteger(min)||min<1||min>1440){msg.textContent='Durée entière de 1 à 1 440 minutes.';return}duration=min*60}
    const k=JSON.stringify([ctx.session,r.revision,action,duration]);if(request?.key!==k)request={key:k,id:crypto.randomUUID()};
    busy=true;message='Enregistrement…';msg.textContent=message;controls.forEach(b=>b.disabled=true);const e=epoch;
    try{const{data,error}=await PP.state.supabase.rpc('pp_generic_timer',{p_session:ctx.session,p_request:request.id,p_expected:r.revision,p_action:action,p_duration:duration});if(e!==epoch||!alive(ctx))return;if(error||!data?.revision)throw Error(error?.message||'Commande non confirmée');request=null;message='Chronomètre enregistré.';}
    catch(err){if(e===epoch&&alive(ctx))message='Commande non confirmée : '+String(err?.message||err)}
    finally{if(e===epoch&&alive(ctx)){busy=false;msg.textContent=message;controls.forEach(b=>b.disabled=false);await refresh()}}
   };
   const button=(label,action)=>{const b=el('button',label,'btn btn-glass btn-sm');b.type='button';b.dataset.timerAction=action;b.disabled=busy;b.onclick=()=>run(action);controls.push(b);return b};
   const row=el('div',undefined,'item-actions-row');row.append(input,button(r.timer_ends_at?'Redémarrer':'Démarrer','start'));
   if(preset!==null){const reset=el('button','Durée prévue','btn btn-glass btn-sm');reset.type='button';reset.setAttribute('aria-label','Reprendre la durée prévue');reset.disabled=busy;reset.onclick=()=>{if(!alive(ctx)||busy)return;draft=String(preset);input.value=draft};row.append(reset);controls.push(reset)}
   if(r.timer_ends_at)row.append(button('Pause chrono','pause'));
   if(r.timer_remaining_seconds>0)row.append(button('Reprendre','resume'));
   if(r.timer_ends_at||r.timer_remaining_seconds!==null)row.append(button('Effacer','clear'));
   section.append(row,msg);
  }
  root.append(section);
 }
 PP.genericTimer={mount,clear};
})();
