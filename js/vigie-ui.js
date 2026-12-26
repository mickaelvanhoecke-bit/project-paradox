/* Vigie local advisory UI: no requests, no storage, no mutation of the decision or grades. */
(function (PP, document) {
  'use strict';
  if (!PP || !PP.vigieClassifier) return;
  const q = id => document.getElementById(id);
  const bounded = v => typeof v === 'string' ? v.trim().slice(0,800) : '';
  const ownScope = () => {
    const s = PP.state;
    if (!s || s.profile?.role !== 'team' || PP.isCandide?.() || !s.activeSession?.id || !s.selectedTeamId) return null;
    if (s.mode !== 'demo-team' && !(s.mode === 'live' && s.user?.id && s.profile.team_id === s.selectedTeamId)) return null;
    const t = (s.teams || []).find(x => x.id === s.selectedTeamId);
    if (!t || (t.session_id != null && t.session_id !== s.activeSession.id)) return null;
    return JSON.stringify([PP.authRouteVersion,s.mode,s.user?.id||null,s.activeSession.id,s.selectedTeamId]);
  };
  const currentInput = () => ({decision:bounded(q('arb-title-input')?.value),justification:bounded(q('arb-justification-input')?.value)});
  const fingerprint = () => JSON.stringify([q('arb-title-input')?.value||'',q('arb-justification-input')?.value||'',q('arb-posture-select')?.value||'',q('arb-paradox-select')?.value||'']);
  let scope = null, resultFingerprint = null, bound = false;
  function clearResult(){
    resultFingerprint=null;
    q('vigie-result')?.replaceChildren();
    if(q('vigie-status'))q('vigie-status').textContent='Réflexion locale, facultative : aucune décision n’est envoyée par Vigie.';
  }
  function scrubDraft(){
    // Existing form draft is global; erase only on authorization / team / promotion change.
    const state=PP.state;
    if(state?.teamFormDraft)Object.assign(state.teamFormDraft,{paradoxId:'',title:'',justification:''});
    for(const id of ['arb-title-input','arb-justification-input','arb-paradox-select'])if(q(id))q(id).value='';
  }
  function reset(){scope=null;scrubDraft();clearResult();if(q('vigie-panel'))q('vigie-panel').hidden=true;}
  function onTeamRender(){
    const next=ownScope();
    if(next!==scope){
      // On first use, HTML form is empty; if any old draft persists from an earlier route, clear it too.
      scrubDraft();clearResult();scope=next;
    }
    if(q('vigie-panel'))q('vigie-panel').hidden=!next;
    if(!next){clearResult();return;}
    if(resultFingerprint!==null && resultFingerprint!==fingerprint())clearResult();
  }
  function addText(parent,tag,text,className){const el=document.createElement(tag);if(className)el.className=className;el.textContent=String(text);parent.append(el);return el;}
  function analyze(){
    onTeamRender();
    if(!scope || ownScope()!==scope || q('team-view')?.classList.contains('hidden'))return;
    const input=currentInput(), result=q('vigie-result');
    clearResult();
    if(!result)return;
    if(!input.decision){q('vigie-status').textContent='Renseignez le titre de votre décision pour lancer la réflexion.';return;}
    try{
      const out=PP.vigieClassifier.coachClassified(input);
      if(ownScope()!==scope)return;
      addText(result,'p',out.mode==='local-ai'?'Thèmes détectés (classification non générative)':'Règles locales · thème non reconnu','vigie-result-label');
      const themes=out.semanticThemes||[];
      if(themes.length){const chips=document.createElement('div');chips.className='vigie-chips';for(const t of themes)addText(chips,'span',t.label,'vigie-chip');result.append(chips);}
      if(out.risks?.length){addText(result,'h4','Points à examiner dans votre texte');const list=document.createElement('ul');for(const r of out.risks)addText(list,'li',r);result.append(list);}
      if(out.questions?.length){addText(result,'h4','Questions pour votre réflexion');const list=document.createElement('ul');for(const r of out.questions)addText(list,'li',r);result.append(list);}
      addText(result,'p','Vigie propose des pistes, pas un corrigé. Seul le Maître du Jeu peut se prononcer sur votre arbitrage.','vigie-note');
      q('vigie-status').textContent='Analyse locale terminée. Aucun envoi ni changement de jauge.';
      resultFingerprint=fingerprint();
    }catch{q('vigie-status').textContent='Vigie momentanément indisponible. Vous pouvez poursuivre votre arbitrage normalement.';}
  }
  function bind(){
    if(bound)return;bound=true;
    q('vigie-analyze')?.addEventListener('click',analyze);
    for(const id of ['arb-title-input','arb-justification-input','arb-posture-select','arb-paradox-select']){
      const e=q(id);e?.addEventListener('input',clearResult);e?.addEventListener('change',clearResult);
    }
    // Clear on intentional submit, not by reading or modifying the normal submission handler.
    q('team-arbitrage-form')?.addEventListener('submit',clearResult);
  }
  // Debrief classifier only reads already-authorized arbitrage records in the active GM session.
  // No rankings, grades, cross-session records, private notes, configuration or replies enter it.
  function debriefData(session,teams,observations){
    const s=PP.state;
    if(s?.profile?.role!=='gm'||!session?.id||s.activeSession?.id!==session.id || !(s.mode==='demo-gm'||s.mode==='live'))return [];
    if(s.mode==='live'&&!s.user?.id)return [];
    const visible=(Array.isArray(teams)?teams:[]).filter(t=>t?.id&&(t.session_id==null||t.session_id===session.id));
    const unique=new Set();const grouping=new Map(visible.map(t=>[t.id,[]]));
    for(const obs of Array.isArray(observations)?observations:[]){
      if(obs?.session_id!==session.id||!grouping.has(obs.team_id)||typeof obs.content!=='string'||!/^\[ARBITRAGE(?:\s[^\]]*)?\]/.test(obs.content))continue;
      if(obs.id&&unique.has(obs.id))continue;if(obs.id)unique.add(obs.id);
      const body=obs.content.replace(/^\[ARBITRAGE[^\]]*\]\s*/,'').replace(/\s*\(Crise\s*:\s*[^)]*\)\s*$/i,'').trim();
      if(body)grouping.get(obs.team_id).push(body);
    }
    return visible.map(t=>{
      const entries=grouping.get(t.id), counts=new Map();let recognized=0;
      // Cap the CPU work while exposing omissions transparently, per team.
      for(const entry of entries.slice(0,100)){
        const sep=entry.indexOf(' — '), decision=bounded(sep<0?entry:entry.slice(0,sep)), justification=sep<0?'':bounded(entry.slice(sep+3));
        const found=PP.vigieClassifier.classify(decision,justification);if(found.length)recognized++;
        for(const theme of found){const old=counts.get(theme.id);counts.set(theme.id,{label:theme.label,question:theme.question,count:(old?.count||0)+1});}
      }
      const themes=[...counts.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'fr')).slice(0,3);
      return {teamName:bounded(t.name)||'Équipe',submitted:entries.length,reviewed:Math.min(100,entries.length),recognized,themes};
    });
  }
  function debriefHtml(session,teams,observations){
    try{
      const entries=debriefData(session,teams,observations);if(!entries.length)return '';
      const escape=x=>PP.escapeHtml(String(x));
      return `<section class="vigie-debrief"><h2>3. Vigie — pistes de débriefing</h2><p>Classification locale non générative des décisions transmises. Les thèmes détectés sont indicatifs ; ces questions ne constituent ni une note, ni un classement, ni une validation. Aucun commentaire privé ou retour du Maître du Jeu n’a servi à l’analyse.</p>${entries.map(e=>`<div class="vigie-debrief-team"><h3>${escape(e.teamName)}</h3><p>${e.reviewed} arbitrage(s) analysé(s), ${e.recognized} avec thème reconnu.${e.submitted>e.reviewed?' Analyse limitée à 100 arbitrages sur '+e.submitted+'.':''}</p>${e.themes.length?e.themes.map(t=>`<p><strong>${escape(t.label)}</strong> (${t.count} arbitrage(s) associé(s))<br>${escape(t.question)}</p>`).join(''):'<p>Aucun thème suffisamment reconnu ; poursuivez le débriefing à partir des décisions réellement documentées.</p>'}</div>`).join('')}</section>`;
    }catch{return '';}
  }
  PP.vigie=Object.freeze({bind,onTeamRender,clearResult,reset,analyze,debriefData,debriefHtml});
})(window.PP,document);
