/* Scenario decision workspace. Data is supplied by the RLS-backed generic snapshot. */
window.PP=window.PP||{};
(()=>{
 let scopeKey='',drafts=new Map(),requestKeys=new Map(),pending=new Set(),messages=new Map(),epoch=0;
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
 const field=(tag,label,value,onChange)=>{const e=el(tag); e.setAttribute('aria-label',label);e.value=value||'';e.oninput=()=>onChange(e.value);return e};
 const btn=(label,action,fn,disabled)=>{const b=el('button',label,'btn btn-glass btn-sm');b.type='button';b.dataset.decisionAction=action;b.onclick=fn;b.disabled=disabled;return b};
 function clear(){epoch++;scopeKey='';drafts.clear();requestKeys.clear();pending.clear();messages.clear()}
 const scope=ctx=>JSON.stringify([ctx.role,ctx.session,ctx.route,ctx.team]);
 const live=ctx=>PP.state?.mode==='live'&&PP.state.profile?.active!==false&&PP.state.profile?.role===ctx.role&&PP.state.activeSession?.id===ctx.session&&PP.authRouteVersion===ctx.route&&(ctx.view==='gm'||PP.state.selectedTeamId===ctx.team);
 function ensure(ctx){const key=scope(ctx);if(scopeKey!==key){clear();scopeKey=key}}
 async function run(key,ctx,rpc,args,refresh,done,status,buttonNodes){
  if(pending.has(key)||scopeKey!==scope(ctx)||!live(ctx))return;
  const localEpoch=epoch,idKey=JSON.stringify(args);
  if(requestKeys.get(key)?.args!==idKey)requestKeys.set(key,{args:idKey,id:crypto.randomUUID()});
  pending.add(key);messages.set(key,'Enregistrement…');status.textContent=messages.get(key);buttonNodes.forEach(b=>b.disabled=true);
  try{
    const {data,error}=await PP.state.supabase.rpc(rpc,{...args,p_request:requestKeys.get(key).id});
    if(epoch!==localEpoch||scopeKey!==scope(ctx)||!live(ctx))return;
    if(error||!data?.id)throw Error(error?.message||'Réponse non confirmée');
    requestKeys.delete(key);messages.set(key,'Décision enregistrée.');done?.();status.textContent=messages.get(key);
  }catch(e){if(epoch===localEpoch&&live(ctx)){messages.set(key,'Opération non confirmée : '+String(e?.message||e));status.textContent=messages.get(key)}}
  finally{if(epoch===localEpoch&&scopeKey===scope(ctx)&&live(ctx)){pending.delete(key);buttonNodes.forEach(b=>b.disabled=false);await refresh()}}
 }
 function mount(root,ctx,snap,refresh){
  if(!Array.isArray(snap?.decisions)||!snap.runtime)return;
  ensure(ctx);const r=snap.runtime,p=snap.projection,gm=ctx.role==='gm'&&ctx.view==='gm',team=ctx.role==='team'&&ctx.view==='team';
  const pane=el('section',undefined,'pp-generic-decisions');pane.append(el('h3','Décisions et arbitrages'));
  const all=snap.decisions.filter(d=>d.session_id===ctx.session&&(gm||d.team_id===ctx.team));const events=new Map((snap.events||[]).map(e=>[e.event_id,e]));
  const names=new Map((PP.state.teams||[]).map(t=>[t.id,t.name]));
  if(team&&r.status==='running'){
   const key='submit:'+r.phase_index;const draft=drafts.get(key)||{text:'',event:''};drafts.set(key,draft);
   const form=el('article',undefined,'pp-generic-card');form.append(el('h4','Proposer une décision'),el('p','Décrivez votre choix et justifiez les conséquences attendues. Le Maître du Jeu reste responsable de sa validation.','muted-text'));
   const select=el('select');select.setAttribute('aria-label','Événement lié');const opt=el('option','Décision libre (sans événement)');opt.value='';select.append(opt);
   for(const e of (snap.events||[]).filter(e=>e.phase_index===r.phase_index)){const o=el('option',e.title);o.value=e.event_id;select.append(o)}
   select.value=draft.event;select.onchange=()=>draft.event=select.value;
   const box=field('textarea','Décision et justification',draft.text,v=>draft.text=v);box.rows=4;box.maxLength=8000;box.placeholder='Notre décision, notre justification…';
   const status=el('p',messages.get(key)||'','muted-text');status.setAttribute('role','status');
   const submit=btn('Soumettre au Maître du Jeu','submit',()=>{
    if(!draft.text.trim()){status.textContent='Saisissez et justifiez votre décision.';return}
    run(key,ctx,'pp_generic_submit_decision',{p_session:ctx.session,p_phase:r.phase_index,p_event:draft.event||null,p_text:draft.text.trim()},refresh,()=>{draft.text='';draft.event='';box.value='';select.value=''},status,[submit]);
   },pending.has(key));
   form.append(select,box,submit,status);pane.append(form);
   if(PP.genericVigie?.mountCoach){const coach=el('div');form.insertBefore(coach,submit);const vigie=PP.genericVigie.mountCoach(coach,{snapshot:snap,context:ctx,readDecision:()=>box.value});box.addEventListener('input',()=>vigie?.clear())}
  }
  if(!all.length)pane.append(el('p','Aucune décision enregistrée.','muted-text'));
  for(const d of all){
   const card=el('article',undefined,'pp-generic-card');card.append(el('small',(names.get(d.team_id)||'Équipe')+' · '+(p.phases[d.phase_index-1]?.title||'Phase '+d.phase_index)),el('h4',({pending:'À arbitrer',accepted:'Acceptée',rejected:'Refusée'})[d.status]||'Décision'),el('p',d.decision_text,'pp-decision-text'));
   if(d.event_id&&events.has(d.event_id))card.append(el('p','Événement : '+events.get(d.event_id).title,'muted-text'));
   if(d.feedback)card.append(el('p','Retour du Maître du Jeu : '+d.feedback,'pp-decision-text'));
   if(d.effects&&Object.keys(d.effects).length){let list=el('ul');for(const [id,value] of Object.entries(d.effects)){const ind=p.indicators.find(i=>i.id===id);if(ind)list.append(el('li',ind.title+' : '+(value>0?'+':'')+Number(value).toLocaleString('fr-FR')+' '+(ind.unit||'')))}card.append(list)}
   if(gm&&d.status==='pending'&&r.status==='running'&&d.phase_index===r.phase_index){
    const key='review:'+d.id,draft=drafts.get(key)||{feedback:'',effects:{}};drafts.set(key,draft);
    const feedback=field('textarea','Retour à l’équipe',draft.feedback,v=>draft.feedback=v);feedback.rows=3;feedback.maxLength=8000;feedback.placeholder='Expliquez votre arbitrage';card.append(feedback,el('p','Impacts éventuels sur les jauges : écarts positifs ou négatifs, pas la nouvelle valeur.','muted-text'));
    const grid=el('div',undefined,'pp-generic-grid');
    for(const ind of p.indicators){const label=el('label',ind.title+' ('+(ind.unit||'unité')+')');const input=field('input','Impact '+ind.title,draft.effects[ind.id]??'',v=>draft.effects[ind.id]=v);input.type='number';input.step='any';input.min='-1000000000000000';input.max='1000000000000000';input.placeholder='0';label.append(input);grid.append(label)}
    card.append(grid);
    const status=el('p',messages.get(key)||'','muted-text');status.setAttribute('role','status');
    let accept,reject;const review=ok=>{
     if(!draft.feedback.trim()){status.textContent='Le retour pédagogique est obligatoire.';return}
     const effects=Object.create(null);if(ok)for(const [id,v] of Object.entries(draft.effects)){if(String(v).trim()==='')continue;let num=Number(v);if(!Number.isFinite(num)||Math.abs(num)>1e15){status.textContent='Impact numérique invalide.';return}if(num)effects[id]=num;}
     run(key,ctx,'pp_generic_review_decision',{p_session:ctx.session,p_decision:d.id,p_expected:r.revision,p_accept:ok,p_feedback:draft.feedback.trim(),p_effects:effects},refresh,()=>drafts.delete(key),status,[accept,reject]);
    };
    accept=btn('Valider et appliquer','accept',()=>review(true),pending.has(key));reject=btn('Refuser sans impact','reject',()=>review(false),pending.has(key));
    card.append(accept,reject,status);
   }
   pane.append(card);
  }
  root.append(pane);
 }
 PP.genericDecisionUI={mount,clear};
})();
