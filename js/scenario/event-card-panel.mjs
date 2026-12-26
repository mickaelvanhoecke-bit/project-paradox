import {importEventCardsPdf,mergeEventCards} from './event-card-import.mjs';
const MAX_FILES=8,MAX_TOTAL=60*1024*1024,MAX_CARDS=250;
export function mountEventCardPanel(root,{canUse,getScenario,onMerge,onState=()=>{},readCards=importEventCardsPdf}={}){
 const doc=root.ownerDocument;let busy=false,disposed=false,token=0,cards=[],sources=[],warnings=[];
 const e=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const allowed=()=>!disposed&&canUse?.()===true&&!!getScenario?.();
 const pending=()=>busy||cards.length>0;
 const button=(label,fn)=>{const b=e('button',label,'btn btn-glass btn-sm');b.type='button';b.onclick=fn;return b};
 const intro=e('p','Ajoutez les cartes événement d’un dossier séparé. Les PDF sont lus sur cet appareil, sans envoi du document. Vous choisissez les cartes et leurs phases avant de les ajouter au brouillon.','muted-text');
 const label=e('label','Cartes événement (PDF texte, 8 fichiers maximum)');label.htmlFor='studio-event-pdfs';
 const picker=e('input');picker.type='file';picker.id='studio-event-pdfs';picker.accept='application/pdf,.pdf';picker.multiple=true;
 const status=e('p','Préparez d’abord un scénario.','muted-text');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const review=e('div',undefined,'ppf-card-review');review.hidden=true;const bulk=e('div',undefined,'ppf-event-bulk');bulk.hidden=true;const count=e('p','','muted-text');const bulkPhase=e('select');bulkPhase.setAttribute('aria-label','Phase pour les cartes sélectionnées');const applyPhase=button('Affecter la phase aux cartes sélectionnées',()=>{if(!allowed()||busy||!bulkPhase.value)return;for(const c of cards)if(c.selected)c.phaseId=bulkPhase.value;confirm.checked=false;render();notify()});const selectAll=button('Tout sélectionner',()=>{if(!allowed())return;cards.forEach(c=>c.selected=true);confirm.checked=false;render();notify()});const selectNone=button('Tout désélectionner',()=>{if(!allowed())return;cards.forEach(c=>c.selected=false);confirm.checked=false;render();notify()});bulkPhase.onchange=update;bulk.append(count,bulkPhase,applyPhase,selectAll,selectNone);const footer=e('div',undefined,'ppf-card-confirm');footer.hidden=true;
 const confirm=e('input');confirm.type='checkbox';confirm.id='studio-event-review-confirm';const confirmLabel=e('label');confirmLabel.htmlFor=confirm.id;confirmLabel.append(confirm,e('span',' J’ai relu le texte destiné aux équipes et retiré les éventuelles consignes privées.'));
 const add=button('Ajouter les cartes sélectionnées au brouillon',()=>{if(!allowed()||busy||!confirm.checked)return;const base=getScenario();try{const result=mergeEventCards(base,cards);reset(false);onMerge(result);status.textContent=`${result.added} carte(s) ajoutée(s) ; ${result.duplicates} doublon(s) ignoré(s). Nouvelle approbation requise si le brouillon a changé.`;update()}catch(err){status.textContent=String(err?.message||err);}});
 const cancel=button('Annuler l’import des cartes',()=>{reset();onState()});
 const notify=()=>{update();onState()};
 function update(){const can=allowed();picker.disabled=!can||busy||cards.length>0;cancel.disabled=!pending();review.hidden=!cards.length&&!warnings.length;footer.hidden=!cards.length;bulk.hidden=!cards.length;const selected=cards.filter(c=>c.selected);count.textContent=`${selected.length} / ${cards.length} carte(s) sélectionnée(s) · ${selected.filter(c=>!c.phaseId).length} sans phase`;bulkPhase.disabled=!can||busy||!selected.length;applyPhase.disabled=bulkPhase.disabled||!bulkPhase.value;selectAll.disabled=!can||busy||selected.length===cards.length;selectNone.disabled=!can||busy||!selected.length;add.disabled=!can||busy||!confirm.checked||!selected.length||selected.some(c=>!c.title.trim()||!c.description.trim()||c.title.length>180||c.description.length>20000||!c.phaseId||!getScenario().phases.some(p=>p.id===c.phaseId));confirm.disabled=!can||busy||!selected.length;}
 function touched(){confirm.checked=false;notify()}
 function field(parent,title,tag,value,handler,opts={}){const wrapper=e('label',undefined,'ppf-field');wrapper.append(e('span',title));const n=e(tag);if(opts.type)n.type=opts.type;if(opts.max)n.maxLength=opts.max;if(tag==='textarea')n.rows=4;if(tag==='select'){for(const [v,t] of opts.options){const o=e('option',t);o.value=v;n.append(o)}}n.value=value??'';n.setAttribute('aria-label',title);n.disabled=!allowed();n.addEventListener(tag==='select'?'change':'input',()=>{handler(n.value);touched()});wrapper.append(n);parent.append(wrapper);return n;}
 function render(){review.replaceChildren();if(warnings.length){const list=e('ul',undefined,'ppf-note');for(const w of new Set(warnings))list.append(e('li',w));review.append(list)}
  const phases=getScenario()?.phases||[];const bulkValue=bulkPhase.value;bulkPhase.replaceChildren(e('option','Choisir une phase commune'));bulkPhase.firstChild.value='';for(const p of phases){const option=e('option',p.title);option.value=p.id;bulkPhase.append(option)}bulkPhase.value=bulkValue;
  cards.forEach((card,i)=>{const box=e('section',undefined,'ppf-row ppf-event-card');const header=e('div',undefined,'ppf-rowhead');const choose=e('label');const cb=e('input');cb.type='checkbox';cb.checked=card.selected;cb.setAttribute('aria-label',`Sélectionner la carte ${i+1}`);cb.onchange=()=>{card.selected=cb.checked;touched()};choose.append(cb,e('span',` Carte ${i+1}`));header.append(choose,e('small',card.fileName||'PDF'));box.append(header);
   field(box,`Titre de la carte ${i+1}`,'input',card.title,v=>card.title=v,{type:'text',max:180});
   field(box,`Texte visible des équipes · carte ${i+1}`,'textarea',card.description,v=>card.description=v,{max:20000});
   field(box,`Phase de déclenchement · carte ${i+1}`,'select',card.phaseId,v=>card.phaseId=v||null,{options:[['','Choisir une phase'],...phases.map((p,j)=>[p.id,p.title||`Phase ${j+1}`])]});
   if(card.phaseHints.length)box.append(e('p',`Repère dans le PDF (à confirmer) : ${card.phaseHints.join(' / ')}`,'muted-text'));
   if(card.privateNotes){const details=e('details',undefined,'ppf-note');details.append(e('summary','Consignes isolées : à conserver dans le PDF source, non ajoutées au jeu'),e('pre',card.privateNotes,'ppf-source'));box.append(details)}review.append(box);
  });
  if(sources.length){const details=e('details',undefined,'ppf-note');details.append(e('summary','Texte intégral des PDF (local, pour contrôle)'));for(const s of sources){details.append(e('h4',s.fileName),e('pre',s.text,'ppf-source'))}review.append(details)}
  update();}
 function reset(message=true){token++;busy=false;cards=[];sources=[];warnings=[];picker.value='';confirm.checked=false;review.replaceChildren();if(message)status.textContent=getScenario()?'Sélectionnez un ou plusieurs PDF de cartes.':'Préparez d’abord un scénario.';update();}
 async function importFiles(input){if(!allowed()||busy||cards.length)return false;const files=Array.from(input||[]);if(!files.length)return false;if(files.length>MAX_FILES||files.reduce((n,f)=>n+Number(f.size??f.byteLength??0),0)>MAX_TOTAL){status.textContent='Limite : 8 PDF et 60 Mo au total (30 Mo maximum par PDF).';picker.value='';return false;}
  const myToken=++token;const phases=JSON.parse(JSON.stringify(getScenario().phases));busy=true;warnings=[];sources=[];cards=[];status.textContent='Lecture locale des cartes…';notify();let successes=0;
  const valid=()=>allowed()&&token===myToken;
  try{for(let i=0;i<files.length;i++){if(!valid())return false;const f=files[i];try{const data=await readCards(f,phases,{onProgress:p=>{if(valid())status.textContent=`PDF ${i+1}/${files.length} · page ${p.page}/${p.pages}`}});if(!valid())return false;
    if(cards.length+data.cards.length>MAX_CARDS)throw new Error('Limite de 250 cartes en prévisualisation : scindez les documents.');
    cards.push(...data.cards);sources.push({fileName:data.source?.fileName||f.name||`PDF ${i+1}`,text:data.extractedText});warnings.push(...data.warnings);successes++;
   }catch(err){if(!valid())return false;warnings.push(`${f.name||`PDF ${i+1}`} : ${String(err?.message||err)}`)}}
   if(valid()){status.textContent=successes?`${cards.length} carte(s) proposée(s) depuis ${successes} PDF. Relisez puis choisissez leurs phases.`:'Aucun PDF de cartes exploitable. Aucun brouillon modifié.';render();return successes>0;}
  }finally{if(valid()){busy=false;picker.value='';render();notify()}}return false;
 }
 picker.addEventListener('change',()=>importFiles(picker.files));confirm.onchange=notify;footer.append(confirmLabel,add);root.append(e('h3','Importer des cartes événement'),intro,label,picker,cancel,status,bulk,review,footer);update();
 return {update,reset,importFiles,pending,dispose(){reset(false);disposed=true;root.replaceChildren();}};
}
