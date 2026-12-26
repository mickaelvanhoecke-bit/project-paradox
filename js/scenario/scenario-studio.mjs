import {importScenarioPdf,validateScenario} from './pdf/scenario-import.mjs';
import {mountScenarioForm} from './scenario-form.mjs';
import {mountPersistencePanel} from './scenario-persistence.mjs';
import {mountEventCardPanel} from './event-card-panel.mjs';
// Import in memory, local export only. Never call PP's session/database/card write APIs.
export function mountScenarioStudio(root,{canUse,readPdf=importScenarioPdf,readCards,exportDraft,persistence,onPrepared}={}){
  const doc=root.ownerDocument;let generation=0,disposed=false,busy=false,approved=null,importWarnings=[],persistedPanel=null,cardPanel=null,controller=null,lastFile=null,retryOcr=false;
  const allowed=()=>!disposed&&canUse?.()===true;
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const button=(label,fn)=>{const b=el('button','btn btn-glass btn-sm',label);b.type='button';b.addEventListener('click',fn);return b};
  const copy=s=>JSON.parse(JSON.stringify(s));
  const intro=el('p','muted-text','Import local d’un cahier des charges PDF, texte ou scan. Vérifiez chaque information, puis approuvez et exportez un brouillon. L’import seul ne crée aucune session ni carte réelle. Ne téléversez pas de documents confidentiels dans GitHub.');
  const label=el('label',null,'Cahier des charges (PDF, 30 Mo max.)');label.htmlFor='studio-scenario-pdf';const picker=el('input');picker.id='studio-scenario-pdf';picker.type='file';picker.accept='application/pdf,.pdf';
  const status=el('p','muted-text','Sélectionnez un document.');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const ocrBtn=button('Reconnaître le texte du scan (OCR local)',()=>{if(allowed()&&!busy&&lastFile)importFile(lastFile,true)});ocrBtn.hidden=true;
  const ocrNote=el('p','muted-text','OCR gratuit en français sur cet appareil, page par page (20 pages maximum). Le premier chargement du moteur nécessite environ 4,6 Mo. Relisez le texte reconnu.');ocrNote.hidden=true;
  const warningsContainer=el('div','ppf-note');const source=el('details');source.append(el('summary',null,'Texte extrait (contrôle)'));const extracted=el('pre','ppf-source');source.append(extracted);source.hidden=true;
  const formHost=el('div');const actions=el('div','item-actions-row');
  const clearBtn=button('Effacer le brouillon',()=>{if(allowed())clear()});
  const approve=button('Approuver le brouillon local',()=>{if(!allowed()||busy||cardPanel?.pending())return;const s=editor.getScenario();const result=validateScenario(s);if(!result.ok){status.textContent='Corrigez les champs requis.';return}approved=copy(s);status.textContent='Brouillon approuvé localement. Il ne modifie pas la simulation.';renderControls()});
  const download=button('Exporter le brouillon approuvé',()=>{if(!allowed()||busy||cardPanel?.pending()||!approved)return;if(exportDraft){exportDraft(copy(approved));return}const url=URL.createObjectURL(new Blob([JSON.stringify(approved,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='project-paradox-scenario.json';doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)});
  function renderWarnings(){warningsContainer.replaceChildren();if(!importWarnings.length)return;const list=el('ul');for(const w of importWarnings)list.append(el('li',null,w));warningsContainer.append(list)}
  function renderControls(){const s=editor.getScenario(),cardPending=cardPanel?.pending()===true;picker.disabled=busy||cardPending||!allowed();ocrBtn.hidden=!retryOcr;ocrNote.hidden=!retryOcr;ocrBtn.disabled=busy||cardPending||!allowed();clearBtn.disabled=!allowed()||(!busy&&!s);approve.disabled=!allowed()||busy||cardPending||!s||!validateScenario(s).ok;download.disabled=!allowed()||busy||cardPending||!approved;cardPanel?.update();persistedPanel?.update()}
  const editor=mountScenarioForm(formHost,{validator:validateScenario,onChange:()=>{if(!allowed())return;cardPanel?.reset();approved=null;persistedPanel?.onEdited();status.textContent='Brouillon modifié : une nouvelle approbation est requise.';renderControls()}});
  function clear(){controller?.abort();controller=null;lastFile=null;retryOcr=false;cardPanel?.reset();persistedPanel?.reset();generation++;busy=false;approved=null;importWarnings=[];picker.value='';source.hidden=true;source.open=false;extracted.textContent='';editor.setDisabled(false);editor.setScenario(null);status.textContent='Sélectionnez un document.';renderWarnings();renderControls()}
  async function importFile(file,ocr=false){if(!allowed()||busy||!file)return false;lastFile=file;retryOcr=false;controller?.abort();controller=new AbortController();const token=++generation;cardPanel?.reset();busy=true;approved=null;status.textContent='Lecture locale en cours…';editor.setDisabled(true);renderControls();
    const current=()=>allowed()&&token===generation;
    try{const data=await readPdf(file,{ocr,signal:controller.signal,onProgress:p=>{if(current())status.textContent=p.mode==='ocr'?`OCR local : page ${p.page} / ${p.pages} · ${p.percent}%`:`Lecture locale : page ${p.page} / ${p.pages}`}});if(!current())return false;persistedPanel?.reset();editor.setScenario(data.scenario);extracted.textContent=data.extractedText;source.hidden=false;retryOcr=!ocr&&Boolean(data.scannedPages?.length);importWarnings=data.warnings||[];renderWarnings();status.textContent='Document importé. Relisez tous les champs avant approbation.';return true}
    catch(e){if(current()){retryOcr=!ocr&&e?.code==='PDF_NO_TEXT';status.textContent=retryOcr?'Ce PDF contient des images plutôt que du texte. Lancez la reconnaissance OCR ci-dessous. Aucun scénario n’a été créé.':'Import impossible : '+String(e?.message||e);}return false}
    finally{if(current()){busy=false;editor.setDisabled(false);renderControls()}}
  }
  picker.addEventListener('change',()=>importFile(picker.files?.[0]));actions.append(clearBtn,approve,download);root.replaceChildren(intro,label,picker,status,ocrBtn,ocrNote,warningsContainer,source,formHost,actions);
  const cardsHost=el('section','ppf-section');root.insertBefore(cardsHost,actions);cardPanel=mountEventCardPanel(cardsHost,{canUse:()=>allowed()&&!busy,getScenario:()=>editor.getScenario(),readCards,onState:renderControls,onMerge:result=>{if(!allowed())return;if(result.added){editor.setScenario(result.scenario);approved=null;persistedPanel?.onEdited();status.textContent='Cartes ajoutées au brouillon privé : une nouvelle approbation est requise.';}renderControls()}});
  if(persistence){const host=el('section','ppf-section');root.append(host);persistedPanel=mountPersistencePanel(host,{api:persistence,canUse:()=>allowed()&&!busy&&!cardPanel?.pending(),getApproved:()=>approved?copy(approved):null,onPrepared,loadDraft:s=>{if(!allowed()||busy)return;cardPanel?.reset();approved=null;importWarnings=[];source.hidden=true;source.open=false;extracted.textContent='';editor.setScenario(s);renderWarnings();status.textContent='Version privée chargée. Relisez puis approuvez le brouillon.';renderControls()}})}
  renderControls();
  return {importFile,importEventFiles:files=>cardPanel.importFiles(files),clear,dispose(){clear();cardPanel?.dispose();persistedPanel?.dispose();disposed=true;generation++;root.replaceChildren()},getDraft:()=>allowed()?editor.getScenario():null,getApproved:()=>allowed()&&approved?copy(approved):null};
}
