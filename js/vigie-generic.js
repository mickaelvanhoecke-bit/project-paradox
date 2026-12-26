/* Vigie on configurable simulations. No network, grades, mutations or private scenario reads.
 * A local statistical classifier selects curated French questions; numeric observations use
 * only the current, already-authorized generic snapshot. Not a generative model.
 */
(function(PP, doc){
  'use strict';
  if(!PP||!doc)return;
  const text=(x,max=800)=>typeof x==='string'?x.trim().slice(0,max):'';
  const arr=x=>Array.isArray(x)?x:[];
  const id=x=>typeof x==='string'&&x.length>0&&x.length<=200?x:null;
  const n=(tag,content,className)=>{const e=doc.createElement(tag);if(content!==undefined)e.textContent=String(content);if(className)e.className=className;return e};
  const addList=(parent,list)=>{const ul=n('ul');for(const item of list)ul.append(n('li',item));parent.append(ul)};
  const heading=(parent,title)=>parent.append(n('h4',title));
  const phaseOf=(snapshot,i)=>text(arr(snapshot.projection.phases)[i-1]?.title,160)||'Phase '+i;
  const roles=new Set(['gm','team']);
  function allowed(snapshot,ctx,role){
    const s=PP.state;
    if(!snapshot?.projection||!snapshot?.runtime||!ctx||!roles.has(role)||ctx.role!==role||
      !s?.user?.id||s.mode!=='live'||s.profile?.role!==role||s.profile?.active===false||
      ctx.route!==PP.authRouteVersion||!id(ctx.session)||s.activeSession?.id!==ctx.session||
      snapshot.runtime.session_id!==ctx.session)return false;
    if(role==='team')return ctx.view==='team'&&id(ctx.team)&&s.selectedTeamId===ctx.team&&s.profile.team_id===ctx.team&&
      arr(s.teams).some(t=>t.id===ctx.team&&t.session_id===ctx.session);
    return ctx.view==='gm';
  }
  function indicators(snapshot,team,session){
    const defs=new Map(arr(snapshot.projection.indicators).filter(x=>id(x?.id)).map(x=>[x.id,x]));
    const seen=new Set(),out=[];
    for(const row of arr(snapshot.values)){
      if(row?.session_id!==session||row.team_id!==team||seen.has(row.indicator_id)||!defs.has(row.indicator_id))continue;
      if(typeof row.value!=='number'&&typeof row.value!=='string')continue;
      if(typeof row.value==='string'&&!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.value))continue;
      const value=Number(row.value);
      if(!Number.isFinite(value)||Math.abs(value)>1e15||!['met','unmet','none'].includes(row.threshold_state))continue;
      const d=defs.get(row.indicator_id),title=text(d.title,160);
      if(!title)continue;
      seen.add(row.indicator_id);
      out.push({id:row.indicator_id,title,unit:text(d.unit,40),value,thresholdState:row.threshold_state});
    }
    return out;
  }
  function classify(decision,justification){
    try{return arr(PP.vigieClassifier?.classify(decision,justification)).filter(x=>id(x?.id)&&text(x.label,100)&&text(x.question,500)).slice(0,3);}
    catch{return [];}
  }
  function coach(snapshot,ctx,input={}){
    if(!allowed(snapshot,ctx,'team')||snapshot.runtime.status!=='running')return null;
    const decision=text(input.decision),justification=text(input.justification);
    if(!decision)return {analysis:false,questions:['Renseignez le texte de votre décision et son raisonnement.'],themes:[],vigilance:[]};
    const values=indicators(snapshot,ctx.team,ctx.session),ranked=classify(decision,justification);
    const questions=[],vigilance=[];
    // Thresholds are private: use the status supplied by the approved server snapshot.
    for(const row of values.filter(i=>i.thresholdState==='unmet').slice(0,4)){
      vigilance.push(row.title+' : '+row.value.toLocaleString('fr-FR',{maximumFractionDigits:8})+(row.unit?' '+row.unit:'')+' — point de vigilance actuel.');
      questions.push('Comment votre décision pourrait-elle affecter « '+row.title+' » et comment le vérifieriez-vous ?');
    }
    if(!questions.length&&values.length){
      questions.push('Parmi vos indicateurs actuels, lequel est le plus lié à cette décision ? Quel signal vous ferait revoir ce choix ?');
    }
    if(arr(snapshot.projection.objectives).some(x=>text(x)))questions.push('Quel objectif publié du scénario justifie votre décision ? Quelle preuve permet de le démontrer ?');
    if(arr(snapshot.projection.constraints).some(x=>text(x)))questions.push('Quelle contrainte publiée avez-vous dû arbitrer ? Quelle alternative avez-vous envisagée ?');
    const events=arr(snapshot.events).filter(e=>e?.session_id===ctx.session&&e.phase_index===snapshot.runtime.phase_index&&text(e.title,160));
    if(events.length)questions.push('Quel événement déjà révélé de cette phase a influencé votre décision ? Pourquoi ?');
    // Curated thematic questions are relevant only when the text yields enough similarity.
    for(const item of ranked.slice(0,2))questions.push(item.question);
    if(!questions.length)questions.push('Quelle hypothèse critique soutient votre choix, et comment pourrez-vous la vérifier ?');
    return {analysis:true,mode:ranked.length?'local-ai':'rules',themes:ranked.map(x=>({id:x.id,label:x.label})),vigilance,questions:[...new Set(questions)].slice(0,8)};
  }
  function mountCoach(root,{snapshot,context,readDecision,readJustification}={}){
    if(!root||!allowed(snapshot,context,'team')||snapshot.runtime.status!=='running')return null;
    const box=n('section',undefined,'vigie-panel');
    box.setAttribute('aria-label','Vigie Paradox');
    const head=n('div',undefined,'vigie-heading');
    const avatar=n('span','◉','vigie-avatar');avatar.setAttribute('aria-hidden','true');
    const titles=n('div');titles.append(n('h4','Vigie Paradox'),n('p','Copilote pédagogique local · gratuit · non génératif','vigie-subtitle'));head.append(avatar,titles);box.append(head);
    let fallback=null;
    if(typeof readDecision!=='function'){
      const label=n('label','Décision et justification (réflexion sans envoi)');fallback=n('textarea');fallback.rows=3;fallback.maxLength=800;fallback.style.width='100%';label.append(fallback);box.append(label);readDecision=()=>fallback.value;
    }
    const button=n('button','Examiner mon raisonnement','btn btn-glass btn-sm');button.type='button';button.style.minHeight='44px';
    const status=n('p','Facultatif : aucun envoi, aucune décision validée par Vigie.','vigie-subtitle');status.setAttribute('role','status');
    const result=n('div',undefined,'vigie-result');result.setAttribute('aria-live','polite');
    box.append(button,status,result);root.append(box);
    // Existing arbitration input is read on a click, never changed. The host can clear
    // advisory output on input/change, and rebuild when the confirmed snapshot changes.
    const clear=()=>{result.replaceChildren();status.textContent='Facultatif : aucun envoi, aucune décision validée par Vigie.'};
    fallback?.addEventListener('input',clear);
    function analyze(){
      clear();
      if(!box.isConnected||!allowed(snapshot,context,'team'))return;
      try{
        const out=coach(snapshot,context,{decision:readDecision(),justification:typeof readJustification==='function'?readJustification():''});
        if(!out)return;
        if(!out.analysis){status.textContent=out.questions[0];return}
        status.textContent='Réflexion locale terminée. Aucun envoi ni changement de jauge.';
        if(out.themes.length){
          const chips=n('div',undefined,'vigie-chips');for(const t of out.themes)chips.append(n('span',t.label,'vigie-chip'));
          result.append(n('p','Thèmes détectés (classification non générative)','vigie-result-label'),chips);
        }else result.append(n('p','Thème non reconnu : contrôle par questions et données locales.','vigie-result-label'));
        if(out.vigilance.length){heading(result,'Indicateurs actuels à examiner');addList(result,out.vigilance)}
        heading(result,'Questions pour approfondir');addList(result,out.questions);
        result.append(n('p','Ces pistes ne constituent ni un corrigé, ni une note, ni une validation. Le Maître du Jeu décide.','vigie-note'));
      }catch{status.textContent='Vigie est indisponible. Vous pouvez poursuivre la simulation normalement.'}
    }
    button.onclick=analyze;
    return Object.freeze({element:box,clear,analyze,dispose(){clear();box.remove()}});
  }
  const decisionStates=['pending','accepted','rejected'];
  function debriefData(snapshot,ctx,teams,decisions){
    if(!allowed(snapshot,ctx,'gm')||!['running','finished','paused'].includes(snapshot.runtime.status))return [];
    const currentTeams=new Set(arr(PP.state.teams).filter(t=>t?.session_id===ctx.session).map(t=>t.id));
    const groups=new Map();
    for(const t of arr(teams)){
      if(id(t?.id)&&t.session_id===ctx.session&&currentTeams.has(t.id)&&!groups.has(t.id)){
        groups.set(t.id,{teamId:t.id,teamName:text(t.name,160)||'Équipe',decisions:[]});
      }
    }
    const seen=new Set(),phaseCount=arr(snapshot.projection.phases).length,currentPhase=snapshot.runtime.phase_index;
    for(const d of arr(decisions)){
      if(!id(d?.id)||seen.has(d.id)||d.session_id!==ctx.session||!groups.has(d.team_id)||
        !Number.isInteger(d.phase_index)||d.phase_index<1||d.phase_index>phaseCount||d.phase_index>currentPhase||
        !decisionStates.includes(d.status)||!text(d.decision_text))continue;
      seen.add(d.id);groups.get(d.team_id).decisions.push(d);
    }
    return [...groups.values()].map(({teamId,teamName,decisions:entries})=>{
      const statuses={pending:0,accepted:0,rejected:0},themes=new Map(),phaseEntries=new Map();
      for(const row of entries){
        statuses[row.status]++;
        phaseEntries.set(row.phase_index,(phaseEntries.get(row.phase_index)||0)+1);
      }
      let reviewed=0,recognized=0;
      // Analyze only bounded recent rows; do not make real KPI causality claims from text.
      const last=[...entries].sort((a,b)=>text(b.submitted_at,80).localeCompare(text(a.submitted_at,80))||a.id.localeCompare(b.id));
      for(const row of last.slice(0,100)){
        reviewed++;
        const found=classify(text(row.decision_text),'');if(found.length)recognized++;
        for(const t of found){const old=themes.get(t.id);themes.set(t.id,{label:t.label,question:t.question,count:(old?.count||0)+1})}
      }
      const values=indicators(snapshot,teamId,ctx.session);
      return {teamId,teamName,submitted:entries.length,reviewed,recognized,statuses,
        phases:[...phaseEntries].sort((a,b)=>a[0]-b[0]).map(([index,count])=>({index,title:phaseOf(snapshot,index),count})),
        indicators:values,themes:[...themes.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'fr')).slice(0,3)};
    });
  }
  function buildDebrief(snapshot,context,teams,decisions){
    const data=debriefData(snapshot,context,teams,decisions);
    if(!data.length)return null;
    const section=n('section',undefined,'vigie-debrief');
    section.append(n('h2','Vigie — bilan pédagogique'),n('p','Bilan Maître du Jeu : décisions enregistrées et état actuel des indicateurs. Classification locale non générative ; thèmes indicatifs, sans note ni classement. Aucun seuil privé, commentaire interne, solution ou texte brut de décision n’est reproduit. Aucune causalité n’est déduite des jauges.'));
    for(const e of data){
      const team=n('article',undefined,'vigie-debrief-team');
      team.style.minWidth='0';
      team.append(n('h3',e.teamName),n('p',e.submitted+' décision(s) enregistrée(s) : '+e.statuses.accepted+' acceptée(s), '+e.statuses.rejected+' refusée(s), '+e.statuses.pending+' en attente.'),
        n('p',e.reviewed+' décision(s) analysée(s), '+e.recognized+' avec thème reconnu.'+(e.submitted>e.reviewed?' Analyse textuelle limitée aux 100 plus récentes.':'')));
      if(e.phases.length){heading(team,'Décisions par phase');addList(team,e.phases.map(p=>p.title+' : '+p.count))}
      if(e.indicators.length){
        heading(team,'État confirmé des indicateurs');
        addList(team,e.indicators.map(i=>i.title+' : '+i.value.toLocaleString('fr-FR',{maximumFractionDigits:8})+(i.unit?' '+i.unit:'')+' — '+({met:'seuil respecté',unmet:'point de vigilance',none:'sans seuil'}[i.thresholdState])));
        for(const i of e.indicators.filter(i=>i.thresholdState==='unmet').slice(0,4))team.append(n('p','À discuter : quelles décisions ont éventuellement contribué au résultat de « '+i.title+' », et sur quelles preuves ?'));
      }
      heading(team,'Pistes de retour d’expérience');
      if(e.themes.length)for(const t of e.themes)team.append(n('strong',t.label+' ('+t.count+' décision(s) associée(s))'),n('p',t.question));
      else team.append(n('p','Aucun thème suffisamment reconnu. Revenez aux décisions documentées, aux objectifs et aux contraintes du scénario.'));
      section.append(team);
    }
    return section;
  }
  let printArea=null,printedSection=null,printCleanup=null;
  function reset(){
    if(printCleanup){window.removeEventListener('afterprint',printCleanup);printCleanup=null;}
    if(printArea&&printedSection?.parentNode===printArea)printArea.replaceChildren();
    printArea=null;printedSection=null;
  }
  function mountDebrief(root,{snapshot,context,teams,decisions}={}){
    if(!root||!allowed(snapshot,context,'gm'))return null;
    const section=buildDebrief(snapshot,context,teams,decisions);
    if(!section)return null;
    const wrapper=n('section',undefined,'pp-generic-card');
    const note=n('p','Le bilan regroupe toutes les équipes de cette promotion. À conserver dans l’espace Maître du Jeu.','muted-text');
    const button=n('button','Imprimer / PDF — bilan Maître du Jeu','btn btn-glass btn-sm');button.type='button';button.style.minHeight='44px';
    wrapper.append(section,note,button);root.append(wrapper);
    button.onclick=()=>{
      if(!wrapper.isConnected||!allowed(snapshot,context,'gm'))return;
      const area=doc.getElementById('pdf-print-area');if(!area)return;
      const report=buildDebrief(snapshot,context,teams,decisions);if(!report)return;
      reset();printArea=area;printedSection=report;
      area.replaceChildren(n('h1','Project Paradox — Bilan Maître du Jeu'),n('p',text(snapshot.projection.title,160)+' · '+phaseOf(snapshot,snapshot.runtime.phase_index)+' · '+(snapshot.runtime.status==='finished'?'Simulation terminée':'Bilan à date')),report);
      printCleanup=reset;window.addEventListener('afterprint',printCleanup,{once:true});
      try{window.print()}catch{reset()}
    };
    return wrapper;
  }
  PP.genericVigie=Object.freeze({mountCoach,mountDebrief,coach,debriefData,buildDebrief,reset});
})(window.PP,document);
