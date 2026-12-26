/* Local event-card PDF import. Raw text remains available for review; no database or network writes. */
import {extractPdf} from './pdf/scenario-import.mjs';
const clean=value=>String(value??'').normalize('NFC').trim();
const fold=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const numbered=/^(?:carte(?:\s+(?:[ée]v[ée]nements?|de\s+crise|crise|choc|al[ée]a))?|[ée]v[ée]nement|crise|choc|al[ée]a)\s*(?:n(?:[°ºo]|um[ée]ro)?\s*\.?\s*)?(\d{1,3})(?:\s*[:.\-—–]\s*(.+)|\s*)$/iu;
const explicit=/^carte\s+(?:[ée]v[ée]nement|de\s+crise|crise|choc|al[ée]a)\s*[:—–-]\s*(.+)$/iu;
const privateHeading=/^(?:notes?\s+(?:priv[ée]es?|du\s+ma[iî]tre\s+du\s+jeu|gm)|r[ée]serv[ée]e?s?\s+(?:au\s+)?ma[iî]tre\s+du\s+jeu|ma[iî]tre\s+du\s+jeu|corrig[ée]|solution(?:s)?(?:\s+attendue?s?)?|consignes?\s+(?:priv[ée]es?|(?:du|pour\s+le)\s+ma[iî]tre\s+du\s+jeu))\s*(?::|—|–|$)/iu;
const phaseLine=/^phase(?:\s+(?:de\s+d[ée]clenchement|cible))?\s*[:=—–-]\s*(.+)$/iu;
const phaseNumber=/^phase\s+(\d{1,3})(?:\s*[:—–-]\s*.*)?$/iu;
const pageHeader=/(?:^|\s)CARTE\s+(\d{1,3})\s*\/\s*(\d{1,3})\s*$/iu;
const legacyProtocol=/^protocole(?:\s+[\dHh:]+)?\s*:/iu;
const pageFooter=/^(?:PROJECT PARADOX.*)?\bCarte\s+\d{1,3}\s+sur\s+\d{1,3}\s*$/iu;
const heading=line=>{const page=pageHeader.exec(line);if(page)return {title:`Carte ${page[1]}`,number:page[1],paginated:true};const num=numbered.exec(line);if(num)return {title:clean(num[2])||`Carte ${num[1]}`,number:num[1]};const ex=explicit.exec(line);return ex?{title:clean(ex[1])}:null;};
function phaseIdFor(value,phases){const v=fold(value);if(!v)return null;const matches=phases.filter(p=>fold(p.title)===v||fold(p.id)===v);if(matches.length===1)return matches[0].id;if(matches.length>1)return null;const m=v.match(/^(?:phase\s+)?(\d{1,3})$/);if(m&&Number(m[1])>=1&&Number(m[1])<=phases.length)return phases[Number(m[1])-1].id;return null;}
export function parseEventCards(text,phases=[],fileName='Cartes événement'){
 const raw=clean(text); if(!raw)throw new Error('Ce document ne contient pas de texte exploitable.');
 const lines=raw.split(/\r?\n/).map(clean).filter(Boolean).filter(l=>!/^page\s+\d+(?:\s*\/\s*\d+)?$/i.test(l));
 const paginatedDeck=lines.some(l=>pageHeader.test(l));const findHeading=line=>paginatedDeck?(pageHeader.test(line)?heading(line):null):heading(line);
 const explicitHeaders=lines.some(l=>findHeading(l));const cards=[],intro=[],warnings=[];let current=null,privateMode=false;
 function start(label,paginated=false){current={title:label,paginated,headerStage:paginated?'activation':'body',titleLines:[],activation:[],descriptionLines:[],privateLines:[],phaseHints:[]};cards.push(current);privateMode=false;}
 if(!explicitHeaders){const first=lines.shift()||clean(fileName).replace(/\.pdf$/i,'')||'Carte événement';start(first);warnings.push('Aucun séparateur de carte numéroté détecté : une seule carte proposée pour ce PDF. Vérifiez le découpage.');}
 for(const line of lines){const h=explicitHeaders?findHeading(line):null;if(h){start(h.title,!!h.paginated);continue;}if(!current){intro.push(line);continue;}
  if(current.paginated&&pageFooter.test(line))continue;
  if(privateHeading.test(line)||legacyProtocol.test(line)){privateMode=true;current.privateLines.push(line);continue;}
  if(privateMode){current.privateLines.push(line);continue;}
  if(current.paginated&&current.headerStage!=='body'){
   if(/\bactivation\s*:/iu.test(line)){current.activation.push(line);current.headerStage='activation-cont';continue;}
   if(current.headerStage==='activation-cont'&&/^(?:paradoxe\s+)?(?:\d+\s*)?(?:\(\s*\d{1,2}[Hh:]\d{2}\s*\))?$/iu.test(line)){current.activation.push(line);continue;}
   if(/^[«“"]|^\d+[.)]\s+|^(?:impact|contexte|cons[ée]quence|d[ée]cisions?)\s*:/iu.test(line)||current.titleLines.length>=3){
    if(current.titleLines.length){current.title=current.titleLines.join(' ');current.headerStage='body';}
    else current.headerStage='body';
   }else{current.titleLines.push(line);current.headerStage='title';continue;}
  }
  const phase=phaseLine.exec(line)||phaseNumber.exec(line);if(phase){current.phaseHints.push(clean(phase[1]));continue;}
  current.descriptionLines.push(line);
 }
 if(!cards.length)throw new Error('Aucune carte événement identifiable.');
 if(intro.length)warnings.push('Texte introductif conservé dans le texte source, non ajouté automatiquement à une carte.');
 const normalized=cards.map(c=>{if(c.titleLines.length)c.title=c.titleLines.join(' ');const refs=[...new Set(c.phaseHints.map(v=>phaseIdFor(v,phases)))];const phaseId=refs.length===1&&refs[0]?refs[0]:null;return {title:c.title.slice(0,180),description:c.descriptionLines.join('\n'),phaseId,phaseHints:[...c.phaseHints,...c.activation.map(x=>'Activation source : '+x)],privateNotes:c.privateLines.join('\n'),selected:true,fileName:clean(fileName)};});
 const unassigned=normalized.filter(c=>!c.phaseId).length,isolated=normalized.filter(c=>c.privateNotes).length;
 if(unassigned)warnings.push(`${unassigned} carte(s) sans phase certaine : choisissez leur déclenchement avant ajout.`);
 if(isolated)warnings.push(`${isolated} carte(s) avec des consignes potentiellement privées isolées : elles ne sont pas ajoutées au texte participant.`);
 if(/\b(?:classeur|onglet|cellule)\s+excel\b|\bclasseur excel\b/iu.test(raw))warnings.push('Consignes Excel historiques détectées : adaptez-les au moteur de jeu avant publication. Aucun calcul ou impact n’est appliqué automatiquement.');
 return {cards:normalized,warnings,extractedText:raw};
}
export async function importEventCardsPdf(file,phases,options={}){
 const r=await extractPdf(file,options);const parsed=parseEventCards(r.text,phases,r.source.fileName);return {...parsed,warnings:[...r.warnings,...parsed.warnings],source:r.source};
}
const identity=card=>JSON.stringify([fold(card.title),fold(card.description),card.phaseId??null]);
export function mergeEventCards(scenario,cards){
 if(!scenario||!Array.isArray(scenario.events)||!Array.isArray(scenario.phases))throw new Error('Préparez d’abord un scénario.');
 if(!Array.isArray(cards))throw new Error('Sélection de cartes invalide.');
 const selected=cards.filter(c=>c.selected);if(!selected.length)throw new Error('Sélectionnez au moins une carte.');
 const phases=new Set(scenario.phases.map(p=>p.id));const draft=JSON.parse(JSON.stringify(scenario));const ids=new Set(draft.events.map(e=>e.id));const known=new Set(draft.events.map(identity));let added=0,duplicates=0;
 for(const card of selected){const title=clean(card.title),description=clean(card.description),phaseId=card.phaseId||null;
  if(!title||title.length>180||!description||description.length>20000)throw new Error(`Carte « ${title.slice(0,80)||'sans titre'} » : titre et description requis (180 / 20 000 caractères maximum).`);
  if(!phaseId||!phases.has(phaseId))throw new Error(`Carte « ${title.slice(0,80)} » : affectez une phase existante avant ajout.`);
  const key=identity({title,description,phaseId});if(known.has(key)){duplicates++;continue;}
  let i=1,id;do{id='event-import-'+i++}while(ids.has(id));ids.add(id);known.add(key);draft.events.push({id,title,description,phaseId});added++;
 }
 if(draft.events.length>250)throw new Error('Le scénario ne peut pas contenir plus de 250 événements. Réduisez la sélection.');
 return {scenario:draft,added,duplicates};
}
