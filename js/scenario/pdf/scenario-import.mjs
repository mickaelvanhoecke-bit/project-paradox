/* Project Paradox — local, reviewable scenario import. No network upload, no live-game write. */
import {classifyPdfPages,scenarioFromClassification} from "./scenario-classification.mjs";
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_PAGES = 80;
const MAX_TEXT = 160000;
const PDF_ASSETS = new URL('./vendor/pdfjs/', import.meta.url);

const clean = v => String(v ?? '').normalize('NFC').trim();
const fold = v => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const unbullet = v => clean(v).replace(/^\s*(?:[•●▪◦*–—-]|\d+[.)])\s+/, '').trim();
const idText = v => fold(v).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const warnOnce = (arr, msg) => { if (!arr.includes(msg)) arr.push(msg); };

export class ScenarioImportError extends Error {
  constructor(code, message) { super(message); this.name = 'ScenarioImportError'; this.code = code; }
}

/** Read browser File/Blob or an already resident Uint8Array without sending document bytes anywhere. */
export async function extractPdf(input, { onProgress = () => {}, fileName = input?.name || 'scenario.pdf', ocr = false, signal, ocrFactory } = {}) {
  const size = input instanceof Uint8Array ? input.byteLength : input?.size;
  if (!size || !Number.isFinite(size) || size > MAX_BYTES)
    throw new ScenarioImportError('PDF_SIZE', 'Le PDF doit être non vide et peser au plus 30 Mo.');
  if (typeof input.arrayBuffer !== 'function' && !(input instanceof Uint8Array))
    throw new ScenarioImportError('PDF_INPUT', 'Sélectionnez un fichier PDF.');
  const bytes = input instanceof Uint8Array ? new Uint8Array(input) : new Uint8Array(await input.arrayBuffer());
  const signature = new TextDecoder().decode(bytes.subarray(0, 1024));
  if (!signature.includes('%PDF-'))
    throw new ScenarioImportError('PDF_SIGNATURE', 'Le fichier choisi ne contient pas une signature PDF valide.');
  const pdfjs = await import(new URL('pdf.min.mjs', PDF_ASSETS));
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', PDF_ASSETS).href;
  const isNode = typeof document === 'undefined';
  const base = name => isNode ? decodeURIComponent(new URL(name + '/', PDF_ASSETS).pathname) : new URL(name + '/', PDF_ASSETS).href;
  const loading = pdfjs.getDocument({
    data: bytes,
    cMapUrl: base('cmaps'), cMapPacked: true,
    standardFontDataUrl: base('standard_fonts'),
    wasmUrl: base('wasm'), useSystemFonts: false,
    disableFontFace: true, isEvalSupported: false, stopAtErrors: true,
    useWasm: false, verbosity: 0,
    // Source bytes only. No external URL, network credential, embedded link or document script executed.
    disableAutoFetch: true, disableStream: true, disableRange: true
  });
  const pages = []; const layoutPages=[]; const warnings = []; const scanned = [];
  let doc, recognizer, ocrPage=0,currentOcrPage=0;
  const abort=()=>{if(signal?.aborted)throw new ScenarioImportError('PDF_CANCELLED','Lecture annulée. Aucun brouillon modifié.')};
  try {
    abort();
    doc = await loading.promise;
    if (doc.numPages > MAX_PAGES)
      throw new ScenarioImportError('PDF_PAGES', 'Ce PDF contient plus de 80 pages. Scindez-le avant import.');
    let total = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      abort();
      const page = await doc.getPage(n);
      try {
        const { items } = await page.getTextContent({ disableNormalization: false });
        const lines = [],layoutLines=[];
        let current = '', priorY = null, priorEndX = null,cell='',rowCells=[],rowHeight=0;
        const flush = () => { if (clean(current)){lines.push(clean(current));layoutLines.push({text:clean(current),height:rowHeight,cells:[...rowCells,clean(cell)].filter(Boolean)});} current = ''; priorEndX = null;cell='';rowCells=[];rowHeight=0; };
        for (const item of items) {
          if (typeof item.str !== 'string') continue;
          const x = item.transform?.[4], y = item.transform?.[5];
          const size = Math.max(2, Math.abs(item.height || item.transform?.[3] || 10));
          if (priorY !== null && Number.isFinite(y) && Math.abs(y - priorY) > size * .5) flush();
          const gap = Number.isFinite(x) && priorEndX !== null ? x - priorEndX : 0;
          const wideSpace=!clean(item.str)&&Number(item.width)>Math.max(18,size*2.15);
          const cellBreak=wideSpace||gap>Math.max(18,size*2.15);
          if(cellBreak&&clean(cell)){rowCells.push(clean(cell));cell='';}
          if (current && !/\s$/.test(current) && !/^\s/.test(item.str) && gap>Math.max(1.2,size*.14)){current+=' ';if(!cellBreak)cell+=' ';}
          current += item.str;if(!wideSpace)cell+=item.str;rowHeight=Math.max(rowHeight,size);
          priorY = Number.isFinite(y) ? y : priorY;
          priorEndX = Number.isFinite(x) ? x + (item.width || 0) : priorEndX;
          if (item.hasEOL) flush();
        }
        flush();
        let text = lines.join('\n'), mode='text';
        if(ocr && text.replace(/\s/g,'').length < 8){
          currentOcrPage=n;
          if(++ocrPage>20)throw new ScenarioImportError('OCR_PAGES','Limite de 20 pages issues d’images par import OCR. Scindez le document.');
          onProgress({page:n,pages:doc.numPages,mode:'ocr',percent:0});
          try{
            if(!recognizer){const factory=ocrFactory || (await import('./ocr-local.mjs')).createLocalOcr;recognizer=await factory({signal,onProgress:percent=>onProgress({page:currentOcrPage,pages:doc.numPages,mode:'ocr',percent})});}
            abort();
            const r=await recognizer.read(page);abort();text=r.text;mode='ocr';
            if(r.confidence<75)warnings.push('OCR page '+n+' : reconnaissance incertaine ; relisez le texte.');
          }catch(e){abort();throw new ScenarioImportError('OCR_READ','Reconnaissance locale interrompue : utilisez une copie PDF texte ou réduisez le document. Aucun scénario n’a été créé.');}
        }
        total += text.length;
        if (total > MAX_TEXT)
          throw new ScenarioImportError('PDF_TEXT_LIMIT', 'Le PDF dépasse le volume de texte accepté. Scindez-le en plusieurs dossiers.');
        if (text.replace(/\s/g, '').length < 8) scanned.push(n);
        pages.push(text);layoutPages.push({page:n,text,mode,lines:mode==='ocr'?text.split(/\r?\n/).map(text=>({text})):layoutLines});
        onProgress({ page: n, pages: doc.numPages });
      } finally { page.cleanup(); }
    }
    const text = pages.join('\n\n').trim();
    if (scanned.length === pages.length || text.replace(/\s/g, '').length < 8)
      throw new ScenarioImportError('PDF_NO_TEXT', 'Ce PDF semble être une image ou un scan sans texte exploitable. Effectuez une reconnaissance de texte (OCR) locale, puis réimportez le PDF. Aucun scénario n’a été créé.');
    if(ocrPage)warnings.push('Texte reconnu localement sur '+ocrPage+' page(s). Vérifiez particulièrement les montants, dates et contraintes avant approbation.');
    if (scanned.length) warnings.push('Pages sans texte exploitable : ' + scanned.join(', ') + '. Elles peuvent être scannées ; vérifiez leur contenu avant validation.');
    return { text, warnings, source:{type:'pdf',fileName:clean(fileName).slice(0,200),pages:doc.numPages,textChars:text.length}, scannedPages:scanned, layoutPages };
  } catch (error) {
    if (error instanceof ScenarioImportError) throw error;
    if (error?.name === 'PasswordException')
      throw new ScenarioImportError('PDF_PASSWORD','Ce PDF est protégé par mot de passe. Utilisez une copie déverrouillée autorisée.');
    throw new ScenarioImportError('PDF_READ','Impossible de lire ce PDF. Vérifiez le fichier et réessayez, sans aucune modification des données du jeu.');
  } finally { await recognizer?.dispose().catch(()=>{}); await loading.destroy().catch(()=>{}); }
}

const SECTION_NAMES = [
  ['context', /^(?:contexte(?:\s+(?:general|client|du projet))?|presentation(?:\s+(?:du projet|du client))?|besoins?\s+(?:du client|client)|enonce|situation|projet\s+et\s+contexte)$/],
  ['objectives', /^(?:objectifs?(?:\s+(?:pedagogiques?|du projet|a atteindre|principaux|strategiques?))?|attendus|resultats? attendus|missions?|enjeux)$/],
  ['constraints', /^(?:contraintes?(?:\s+(?:du projet|techniques?|budgetaires?|principales|imposees?))?|exigences?|regles?|limites?|cahier des charges)$/],
  ['phases', /^(?:phases?(?:\s+(?:du projet|du jeu|de jeu|de la simulation))?|etapes?|deroulement|planning|calendrier|jalons?)$/],
  ['indicators', /^(?:indicateurs?(?:\s+(?:de performance|du jeu|cles|de suivi))?|kpis?|jauges?|criteres?\s+d.evaluation|mesures? de performance)$/],
  ['events', /^(?:evenements?(?:\s+(?:du jeu|a declencher))?|cartes?(?:\s+(?:evenements?|de crise|crises?|chocs?))?|crises?|chocs?|imprevus|aleas?)$/]
];

function sectionFor(label) {
  const f = fold(label).replace(/^\s*\d+(?:\.\d+)*[.)\s:-]+/, '').replace(/[\s:;.-]+$/, '');
  return SECTION_NAMES.find(([,reg])=>reg.test(f))?.[0] || null;
}
function splitTitle(line, fallback) {
  const v=unbullet(line);
  const m=v.match(/^(.{1,160}?)\s*(?::|\s+[—–]\s+)\s*(.+)$/);
  return m ? {title:clean(m[1]),description:clean(m[2])} : {title:v.slice(0,180) || fallback,description:v.length>180?v:''};
}
function addIdentified(items, title, prefix) {
  const base = prefix + '-' + (idText(title) || String(items.length+1));
  let id = base, n=2; while(items.some(i=>i.id===id)) id=base+'-'+n++;
  return id;
}
function splitNumericIndicator(line) {
  const out=splitTitle(line,'Indicateur');
  let title=out.title, unit='', initialValue=null;
  const unitMatch=title.match(/^(.*?)\s*\((.{1,24})\)\s*$/);
  if(unitMatch){title=clean(unitMatch[1]);unit=clean(unitMatch[2]);}
  const numeric=out.description.match(/^(?:valeur initiale\s*[:=]?\s*)?(-?[\d\s\u00a0\u202f]+(?:[,.]\d+)?)\s*(€|EUR|%|jours?|semaines?|heures?|tCO₂|kg|points?)?\s*$/i);
  if(numeric){
    const val=Number(numeric[1].replace(/\s/g,'').replace(',','.'));
    if(Number.isFinite(val)){initialValue=val;unit=unit||clean(numeric[2]);}
  }
  return {title,unit,initialValue,description:out.description};
}

/** Deterministic French heading convention. This is intentionally a draft, not an AI interpretation. */
export function draftFromText(input, source={type:'text',fileName:'',pages:0,textChars:0}) {
  const text=clean(input);
  const scenario={
    schemaVersion:'1.0', title:'', context:'', objectives:[],constraints:[],phases:[],
    indicators:[],events:[],unclassified:[],
    source:{type:source?.type||'text',fileName:clean(source?.fileName),pages:source?.pages||0,textChars:source?.textChars||text.length}
  };
  const warnings=[];
  const lines=text.split(/\r?\n/).map(clean).filter(Boolean);
  let current='unclassified', lastPhase=null,lastEvent=null;
  const phaseNums=new Map(),durationConflicts=new Set();
  function addPhase(value) {
    const m=unbullet(value).match(/^(?:phase|etape|etape|p)\s*(\d+)\s*(?:[-:—–.]\s*|\s+)?(.*)$/i);
    const parsed=splitTitle(m?.[2]||value,'Phase '+(scenario.phases.length+1));
    const label=parsed.title || 'Phase '+(m?.[1]||scenario.phases.length+1);
    const id=addIdentified(scenario.phases,m?.[1]||label,'phase');
    const item={id,title:label,description:parsed.description};
    scenario.phases.push(item);
    if(m)phaseNums.set(m[1],id);
    lastPhase=item;lastEvent=null;
    return item;
  }
  for(const raw of lines){
    if(/^(?:page\s*)?\d+\s*(?:\/\s*\d+)?$/i.test(raw))continue;
    const h=raw.match(/^(.{1,90}?)\s*:\s*(.*)$/);
    if(h && /^(?:titre(?: du (?:projet|scenario|jeu))?|nom (?:du projet|du scenario)|projet)$/i.test(fold(h[1]))){
      scenario.title=clean(h[2]);continue;
    }
    const explicitPhase=raw.match(/^(?:phase|étape|etape|p)\s*(\d+)(?:\b|\s|[-:—–])/i);
    const eventLine=/^(?:evenement|crise|choc|carte)\s*(?:\d+\s*)?(?:[:—–-]\s*|\s+)/.test(fold(unbullet(raw)));
    // A heading with suffix content changes section; bare sections do not create data.
    const sec=sectionFor(h ? h[1] : raw);
    if(sec){current=sec;lastEvent=null;if(!h?.[2])continue;}
    const value=unbullet(sec && h ? h[2] : raw);
    if(!value)continue;
    if(!scenario.title && current==='unclassified' && !explicitPhase && !eventLine && value.length<=180){
      scenario.title=value;continue;
    }
    if(explicitPhase && !sec && current!=='events'){
      current='phases';addPhase(value);continue;
    }
    if(eventLine && current!=='events' && !sec){current='events';}
    switch(current){
      case 'context':scenario.context+=(scenario.context?'\n':'')+value;break;
      case 'objectives':scenario.objectives.push(value);break;
      case 'constraints':scenario.constraints.push(value);break;
      case 'phases':
        if(lastPhase&&/^dur[ée]e(?:\s+(?:pr[ée]vue|indicative|de la phase))?\s*:/iu.test(value)){
          lastPhase.description+=(lastPhase.description?'\n':'')+value;
          const duration=value.match(/^dur[ée]e(?:\s+(?:pr[ée]vue|indicative|de la phase))?\s*:\s*(\d{1,4})\s*min(?:ute)?s?\s*$/iu);
          const minutes=duration?Number(duration[1]):null;
          if(minutes===null||minutes<1||minutes>1440){warnOnce(warnings,'Une durée de phase n’a pas été interprétée : renseignez la durée indicative en minutes.');break;}
          if(durationConflicts.has(lastPhase.id))break;
          if(lastPhase.durationMinutes!==undefined&&lastPhase.durationMinutes!==minutes){delete lastPhase.durationMinutes;durationConflicts.add(lastPhase.id);warnOnce(warnings,'Durées de phase contradictoires : choisissez une durée en minutes lors de la relecture.');break;}
          lastPhase.durationMinutes=minutes;break;
        }
        if(lastPhase && !/^(?:[-•*]|\d+\s*[.)])\s+/.test(raw) && !explicitPhase && !/[:—–]/.test(value)){
          lastPhase.description+=(lastPhase.description?'\n':'')+value;
        }else addPhase(value);
        break;
      case 'indicators':{
        const entry=splitNumericIndicator(value);
        entry.id=addIdentified(scenario.indicators,entry.title,'indicator');
        scenario.indicators.push(entry);break;
      }
      case 'events':{
        if(lastEvent && !eventLine && !/^(?:[-•*]|\d+\s*[.)])\s+/.test(raw) && !/[:—–]/.test(value)){
          lastEvent.description+=(lastEvent.description?'\n':'')+value;break;
        }
        const parsed=splitTitle(value,'Événement '+(scenario.events.length+1));
        const phaseMatch=value.match(/\bphase\s+(\d+)\b/i);
        lastEvent={id:addIdentified(scenario.events,parsed.title,'event'),title:parsed.title,
          phaseId:phaseMatch ? phaseNums.get(phaseMatch[1])||null : null,
          description:parsed.description||value};
        scenario.events.push(lastEvent);
        if(phaseMatch && !lastEvent.phaseId)warnOnce(warnings,'Une phase d’événement n’est pas identifiée : complétez phaseId lors de la relecture.');
        break;
      }
      default:scenario.unclassified.push(value);
    }
  }
  if(!scenario.title)scenario.title=clean(source?.fileName).replace(/\.pdf$/i,'');
  if(scenario.unclassified.length>80){
    const originalCount=scenario.unclassified.length,chunks=[];let chunk='';
    for(const line of scenario.unclassified){if(chunk&&chunk.length+line.length+1>1600){chunks.push(chunk);chunk='';}chunk+=(chunk?'\n':'')+line;}
    if(chunk)chunks.push(chunk);scenario.unclassified=chunks;
    warnings.push(originalCount+' lignes hors rubrique sont regroupées en '+chunks.length+' blocs de lecture. Le texte intégral reste accessible ; répartissez les éléments utiles dans les zones du scénario.');
  }else if(scenario.unclassified.length)warnings.push(scenario.unclassified.length+' ligne(s) hors rubrique restent à classer.');
  warnings.push('Préremplissage par règles de lecture des rubriques, sans interprétation automatique des données métier. Relisez le texte, vérifiez tous les chiffres et complétez les champs.');
  return {scenario,warnings};
}

export async function importScenarioPdf(input, options={}) {
  const {text,source,warnings:extractWarnings,scannedPages,layoutPages}=await extractPdf(input,options);
  const classification=classifyPdfPages(layoutPages,options.profile);
  const {scenario,warnings,evidence}=scenarioFromClassification(classification,source);
  return {scenario,extractedText:text,warnings:[...extractWarnings,...warnings],scannedPages,classification,evidence,extractionWarnings:extractWarnings};
}

export function validateScenario(s) {
  const errors=[],warnings=[];
  const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const isString=x=>typeof x==='string';
  const keysOnly=(obj,keys,path)=>{for(const k of Object.keys(obj))if(!keys.includes(k))errors.push(path+' : champ non prévu « '+k+' ».');};
  const shortText=(v,name,max=4000,required=true)=>{
    if(!isString(v)||v.length>max||(required&&!v.trim()))errors.push(name+' : texte '+(required?'non vide ':'')+'de '+max+' caractères au maximum.');
  };
  if(!isObj(s))return {ok:false,errors:['Le JSON doit contenir un objet scénario.'],warnings};
  keysOnly(s,['schemaVersion','title','context','objectives','constraints','phases','indicators','events','unclassified','source'],'Scénario');
  if(s.schemaVersion!=='1.0')errors.push('schemaVersion doit être « 1.0 ».');
  shortText(s.title,'Titre',180);
  shortText(s.context,'Contexte',20000,false);
  const strArr=(name,required=false,max=2000)=>{
    if(!Array.isArray(s[name])){errors.push(name+' : tableau requis.');return;}
    if(required&&!s[name].length)errors.push(name+' : renseignez au moins une valeur.');
    if(s[name].length>max)errors.push(name+' : trop de lignes.');
    s[name].slice(0,max+1).forEach((v,i)=>shortText(v,name+'['+i+']',8000));
  };
  strArr('objectives',true,200);strArr('constraints',false,200);strArr('unclassified',false,4000);
  const checkObjs=(name,required,extraKeys,keys)=>{
    if(!Array.isArray(s[name])){errors.push(name+' : tableau requis.');return new Set();}
    if(required&&!s[name].length)errors.push(name+' : ajoutez au moins une phase.');
    if(s[name].length>250)errors.push(name+' : 250 entrées maximum.');
    const ids=new Set();
    s[name].slice(0,251).forEach((entry,i)=>{
      const prefix=name+'['+i+']';
      if(!isObj(entry)){errors.push(prefix+' : objet requis.');return;}
      keysOnly(entry,['id','title','description',...extraKeys],prefix);
      if(!isString(entry.id)||!entry.id.trim()||!/^[-a-zA-Z0-9_]{1,100}$/.test(entry.id)||ids.has(entry.id))errors.push(prefix+' : identifiant unique requis.');
      else ids.add(entry.id);
      shortText(entry.title,prefix+'.title',180);
      shortText(entry.description,prefix+'.description',20000,false);
      keys(entry,prefix);
    });return ids;
  };
  const phaseIds=checkObjs('phases',true,['durationMinutes'],(phase,p)=>{
    const n=phase.durationMinutes;if(n!==undefined&&n!==null&&(!Number.isInteger(n)||n<1||n>1440))errors.push(p+'.durationMinutes : durée entière de 1 à 1 440 minutes, ou vide.');
  });
  checkObjs('indicators',false,['unit','initialValue','target','direction'],(i,p)=>{
    shortText(i.unit,p+'.unit',24,false);
    if(i.initialValue!==null&&!(typeof i.initialValue==='number'&&Number.isFinite(i.initialValue)))errors.push(p+'.initialValue : nombre fini ou null.');
    if(i.target!==undefined&&i.target!==null&&!(typeof i.target==='number'&&Number.isFinite(i.target)))errors.push(p+'.target : nombre fini ou null.');
    if(i.direction!==undefined&&i.direction!==null&&!['min','max'].includes(i.direction))errors.push(p+'.direction : min ou max.');
    if((i.target!==undefined&&i.target!==null)!==(['min','max'].includes(i.direction)))errors.push(p+' : renseignez target et direction ensemble.');
  });
  checkObjs('events',false,['phaseId'],(e,p)=>{
    if(e.phaseId!==null&&(!isString(e.phaseId)||!phaseIds.has(e.phaseId)))errors.push(p+'.phaseId : phase inexistante (utilisez null si inconnue).');
  });
  if(!isObj(s.source)||!['pdf','text'].includes(s.source.type)||
      !isString(s.source.fileName)||s.source.fileName.length>200||
      !Number.isInteger(s.source.pages)||s.source.pages<0||s.source.pages>MAX_PAGES||
      !Number.isInteger(s.source.textChars)||s.source.textChars<0||s.source.textChars>MAX_TEXT)
    errors.push('Métadonnées source invalides.');
  else keysOnly(s.source,['type','fileName','pages','textChars'],'source');
  if(Array.isArray(s.constraints)&&!s.constraints.length)warnings.push('Aucune contrainte renseignée.');
  if(Array.isArray(s.indicators)&&!s.indicators.length)warnings.push('Aucun indicateur renseigné.');
  if(Array.isArray(s.events)&&!s.events.length)warnings.push('Aucun événement renseigné.');
  if(Array.isArray(s.unclassified)&&s.unclassified.length)warnings.push('Des lignes restent hors rubrique : conservez-les ou classez-les avant approbation.');
  if(!clean(s.context))warnings.push('Contexte non renseigné.');
  return {ok:errors.length===0,errors,warnings};
}

const el=(tag,attrs={},text='')=>{
  const node=document.createElement(tag);
  for(const [key,val] of Object.entries(attrs)){
    if(key==='class')node.className=val;else node.setAttribute(key,val);
  }
  if(text)node.textContent=text;
  return node;
};

/** Optional UI. GM guard must be passed by the host; onApprove receives only an explicit validated draft. */
export function mountScenarioImport(container,{canUse=()=>false,onApprove=()=>{},onError=()=>{}}={}) {
  if(typeof container==='string')container=document.querySelector(container);
  if(!container)throw new Error('Conteneur import PDF absent');
  const panel=el('section',{class:'pp-scenario-import'});
  const header=el('h2',{},'Importer un cahier des charges');
  const info=el('p',{},'Maître du Jeu — PDF texte → brouillon JSON modifiable. Analyse locale et gratuite ; aucun événement envoyé aux équipes. Scans : OCR local requis.');
  const picker=el('input',{type:'file',accept:'application/pdf,.pdf','aria-label':'Choisir un fichier PDF'});
  const read=el('button',{type:'button',class:'btn btn-primary'},'Analyser le PDF');
  const status=el('p',{role:'status','aria-live':'polite'},'Sélectionnez un PDF.'); 
  const preview=el('details');preview.append(el('summary',{},'Texte extrait (contrôle)'));
  const sourceText=el('pre',{class:'pp-scenario-source'});preview.append(sourceText);
  const label=el('label',{},'Scénario JSON (modifiez les champs avant validation)');
  const editor=el('textarea',{rows:'20',spellcheck:'false','aria-label':'Scénario JSON modifiable',class:'pp-scenario-json'});
  const messages=el('ul',{'aria-live':'polite'});
  const validate=el('button',{type:'button',class:'btn btn-glass'},'Vérifier le JSON');
  const approve=el('button',{type:'button',class:'btn btn-primary'},'Approuver le brouillon');
  const download=el('button',{type:'button',class:'btn btn-glass'},'Télécharger le JSON approuvé');
  const actions=el('div',{class:'item-actions-row'});actions.append(validate,approve,download);
  panel.append(header,info,picker,read,status,preview,label,editor,messages,actions);container.replaceChildren(panel);
  const style=el('style',{},'.pp-scenario-import{display:grid;gap:12px;min-width:0}.pp-scenario-import textarea{width:100%;box-sizing:border-box;font:13px/1.5 monospace;padding:12px;border:1px solid currentColor;border-radius:10px;background:var(--glass-surface,transparent);color:inherit}.pp-scenario-import pre{max-height:250px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}.pp-scenario-import input{max-width:100%}.pp-scenario-import .item-actions-row{display:flex;flex-wrap:wrap;gap:8px}.pp-scenario-import label{font-weight:600}.pp-scenario-import ul{margin:0;padding-left:22px;overflow-wrap:anywhere}');
  panel.append(style);
  let approved=null,importWarnings=[],request=0,disposed=false;
  const allowed=()=>!disposed&&!!canUse();
  const lock=()=>{
    if(allowed())return false;
    request++;picker.value='';editor.value='';sourceText.textContent='';messages.replaceChildren();
    approved=null;importWarnings=[];status.textContent='Fonction réservée au Maître du Jeu.';
    [picker,read,editor,validate,approve,download].forEach(x=>x.disabled=true);return true;
  };
  const renderMessages=(err,wrn)=>{
    messages.replaceChildren();
    err.forEach(x=>messages.append(el('li',{},'⚠ '+x)));
    wrn.forEach(x=>messages.append(el('li',{},'ℹ '+x)));
  };
  const readEditor=()=>{
    try{return JSON.parse(editor.value);}catch{return null;}
  };
  const review=()=>{
    if(lock())return null;
    const draft=readEditor();
    const res=validateScenario(draft);
    renderMessages(res.errors,[...new Set([...importWarnings,...res.warnings])]);
    status.textContent=res.ok?'JSON valide. Relisez-le et approuvez explicitement le brouillon.':'Corrigez les erreurs indiquées.';
    approve.disabled=!res.ok;
    return res.ok?draft:null;
  };
  picker.addEventListener('change',()=>{if(lock())return; request++;read.disabled=false;approved=null;editor.value='';sourceText.textContent='';messages.replaceChildren();importWarnings=[];download.disabled=true;approve.disabled=true;status.textContent=picker.files?.length?'PDF prêt à analyser.':'Sélectionnez un PDF.';});
  read.addEventListener('click',async()=>{
    if(lock())return;
    if(!picker.files?.[0]){status.textContent='Sélectionnez un PDF.';return;}
    const ticket=++request,file=picker.files[0];approved=null;download.disabled=true;approve.disabled=true;
    read.disabled=true;editor.value='';sourceText.textContent='';messages.replaceChildren();status.textContent='Analyse locale en cours…';
    try{
      const data=await importScenarioPdf(file,{onProgress:(p)=>{if(ticket===request&&allowed())status.textContent='Lecture page '+p.page+' / '+p.pages+'…';}});
      if(ticket!==request||lock())return;
      editor.value=JSON.stringify(data.scenario,null,2);sourceText.textContent=data.extractedText;importWarnings=data.warnings;review();
    }catch(error){if(ticket===request&&allowed()){status.textContent=error.message||'Import impossible.';onError(error);}}
    finally{if(ticket===request&&allowed())read.disabled=false;}
  });
  editor.addEventListener('input',()=>{if(lock())return;approved=null;download.disabled=true;approve.disabled=true;status.textContent='JSON modifié. Vérifiez et approuvez le brouillon.';messages.replaceChildren();});
  validate.addEventListener('click',()=>review());
  approve.addEventListener('click',async()=>{
    const draft=review();if(!draft)return;
    const snapshot=JSON.stringify(draft);
    approve.disabled=true;
    try{
      await onApprove(JSON.parse(snapshot));
      if(lock()||JSON.stringify(readEditor())!==snapshot)return;
      approved=snapshot;download.disabled=false;status.textContent='Brouillon approuvé localement. Aucune promotion ni session modifiée.';
    }catch(e){if(!lock()){status.textContent='Impossible d’approuver le brouillon.';approve.disabled=false;onError(e);}}
  });
  download.addEventListener('click',()=>{
    if(lock()||!approved||JSON.stringify(readEditor())!==approved)return;
    const blob=new Blob([JSON.stringify(JSON.parse(approved),null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=el('a',{href:url,download:(idText(JSON.parse(approved).title)||'scenario')+'.json'});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  approve.disabled=true;download.disabled=true;lock();
  return {getApproved:()=>allowed()&&approved?JSON.parse(approved):null,refreshAccess:()=>lock(),clear:()=>{request++;picker.value='';editor.value='';sourceText.textContent='';approved=null;importWarnings=[];messages.replaceChildren();download.disabled=true;approve.disabled=true;read.disabled=false;status.textContent='Sélectionnez un PDF.';lock();},dispose:()=>{disposed=true;request++;panel.remove();}};
}
