/* Local deterministic rules and V6 classifier bundled without model or network runtime. */
(function(global){
"use strict";
const cleanRule = (x, max = 500) => typeof x === 'string' ? x.trim().slice(0,max) : '';
const toList = (x, max=6) => (Array.isArray(x)?x:typeof x==='string'?[x]:[]) .slice(0,max).map(y=>typeof y==='string'?cleanRule(y,200):cleanRule(y?.label||y?.title||y?.name||y?.description,200)).filter(Boolean);
const low = x=>String(x).toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const finite = v => typeof v==='number' && Number.isFinite(v);
function safeIndicators(raw) {
  const list=Array.isArray(raw)?raw:raw&&typeof raw==='object'?Object.entries(raw).map(([name,value])=>typeof value==='object'&&value?{name,...value}:{name,current:value}):[];
  return list.slice(0,8).map(x=>{
    const name=cleanRule(x?.name||x?.label||x?.key,100);
    let current=x?.current??x?.value??x?.actual; let target=x?.target??x?.threshold;
    if(!finite(current))current=undefined;if(!finite(target)) target=undefined;
    const direction=x?.direction==='min'?'min':x?.direction==='max'?'max':null;
    return {name,current,target,direction,unit:cleanRule(x?.unit,20)};
  }).filter(x=>x.name);
}
function normalize(raw={}) {
 const s=raw.scenario&&typeof raw.scenario==='object'?raw.scenario:{};
 return { decision:cleanRule(raw.decision,800), justification:cleanRule(raw.justification,800), phase:cleanRule(raw.phase,80), objectives:toList(s.objectives), constraints:toList(s.constraints), indicators:safeIndicators(raw.indicators??s.indicators) };
}
function ruleChecks(ctx){
 const risks=[], questions=[], checks=[];
 const all=low(ctx.decision+' '+ctx.justification);
 const add=(id,label,risk,q)=>{checks.push({id,status:'à vérifier',label}); if(risk)risks.push(risk);if(q)questions.push(q)};
 if(!ctx.decision){add('decision','Décision absente','Impossible d’analyser une décision non renseignée.','Quelle décision concrète souhaitez-vous prendre ?');}
 if(ctx.decision && ctx.justification.length<25) add('justification','Justification insuffisante','Le raisonnement et ses hypothèses ne sont pas explicités.','Qu’est-ce qui motive ce choix plutôt qu’une autre option ?');
 if(ctx.decision && !/(risque|contrainte|incertitud|hypothes|dependan|bloqu|consequen|defaut|potentiel|inquiet|alea)/.test(all)) add('risk','Risques et hypothèses non explicités','Aucun risque n’est formulé explicitement dans le texte transmis.','Quel risque majeur pourriez-vous sous-estimer ?');
 if(ctx.decision && !/(budget|cout|prix|euros|€|depens|econom|financ)/.test(all)) add('cost','Impact financier non explicité','Le coût ou le budget n’est pas mentionné.','Quelle conséquence ce choix pourrait-il avoir sur votre budget ?');
 if(ctx.decision && !/(delai|planning|date|semaine|jour|mois|temps|echeance)/.test(all)) add('time','Impact planning non explicité','L’effet sur les échéances n’est pas précisé.','Quel jalon ou quelle marge du planning pourrait être affecté ?');
 if(ctx.decision && !/(qualit|exigenc|client|objectif|livrabl|attent|satisf|conform)/.test(all)) add('quality','Impact client / qualité non explicité','Le lien aux exigences ou à la qualité n’apparaît pas dans la justification.','Quel objectif ou besoin client préservez-vous avec cette décision ?');
 if(ctx.decision && !/(mesur|indicat|verifi|ctrl|control|suiv|critere|kpi)/.test(all)) add('metric','Critère de suivi absent','Il manque un critère explicite permettant de réévaluer le choix.','À quel indicateur saurez-vous que votre décision fonctionne ?');
 for(const i of ctx.indicators){
  if(!finite(i.current)||!finite(i.target)||!i.direction)continue;
  if((i.direction==='max'&&i.current>i.target)||(i.direction==='min'&&i.current<i.target)){
    const relation=i.direction==='max'?'supérieure au maximum':'inférieure au minimum';
    checks.unshift({id:'threshold:'+i.name,status:'à vérifier',label:`${i.name} hors seuil`});risks.unshift(`${i.name} : valeur ${i.current}${i.unit?' '+i.unit:''} ${relation} ${i.target}${i.unit?' '+i.unit:''}.`);questions.unshift(`Comment votre décision peut-elle affecter l’indicateur « ${i.name} » déjà hors seuil ?`);
  } else checks.push({id:'threshold:'+i.name,status:'ok',label:`${i.name} dans le seuil fourni`});
 }
 if(ctx.decision && ctx.constraints.length)questions.push(`Quelle contrainte du scénario avez-vous jugée prioritaire, et quelle preuve permet de le démontrer ?`);
 if(ctx.decision && ctx.objectives.length)questions.push('Quel objectif mesurable votre décision contribue-t-elle à atteindre ?');
 if(ctx.decision && !questions.length)questions.push('Quel signal vous amènerait à revoir ce choix ? Quelles données vous manquent encore ?');
 return {risks:risks.slice(0,6),questions:questions.slice(0,5),checks,summary:ctx.decision?`${checks.filter(x=>x.status!=='ok').length} point(s) de vigilance ; il s’agit de questions à vérifier, pas d’une validation de votre décision.`:'Saisissez une décision pour démarrer la réflexion.',mode:'rules',label:'Mode pédagogique gratuit · règles locales (non génératif)',model:null,error:null,aiText:null};
}
function coachWithRules(raw){return ruleChecks(normalize(raw));}

/**
 * Vigie — compact non-generative French text classifier.
 * Uses TF-IDF word/stem & character n-gram vectors learned from labelled,
 * synthetic coaching examples. Class centroids select curated questions;
 * it cannot produce new text, grade students, or decide autonomously.
 */

const themes=[
 ['budget','Budget et financement','Quelle hypothèse financière justifie ce choix et quel indicateur vous alerterait si le coût dépassait vos prévisions ?',[
  'le budget est dépassé et il faut réduire les dépenses','choisir un fournisseur moins cher pour économiser','négocier des prix et des coûts supplémentaires','diminuer le financement prévu','surcoût lié aux achats de matériel','réallouer les euros disponibles','investissement et rentabilité de la solution','marge financière et trésorerie','arbitrage entre deux offres commerciales','prix du transport et frais imprévus','engager une dépense pour l’équipement','chiffrer le retour financier et les économies','tarif du sous traitant et hausse de facture','l’enveloppe financière ne suffit plus','réduction des charges et coût unitaire']],
 ['planning','Délais et planning','Quel jalon et quelles dépendances du planning seront touchés par cette décision, et comment vérifierez-vous cet impact ?',[
  'repousser la date de livraison de deux semaines','accélérer le déploiement pour respecter une échéance','le calendrier glisse et les tâches sont en retard','revoir le chemin critique et les jalons','avancer le lancement du chantier','retarder la mise en service','réorganiser le planning en parallèle','déplacer une échéance au mois prochain','le délai prévu est trop court','planifier la recette avant le démarrage','tenir les dates malgré les retards','raccourcir la durée de production','organiser les étapes dans le temps','finir avant la date contractuelle','identifier des tâches qui conditionnent le calendrier']],
 ['quality','Qualité et conformité','Quelle exigence ou quelle preuve de qualité pourriez-vous compromettre, et comment vérifieriez-vous sa satisfaction ?',[
  'supprimer les tests d’intégration pour livrer plus vite','des défauts de conformité sont encore présents','réduire les contrôles qualité du produit','vérifier le respect du cahier des charges','la fiabilité du système n’est pas garantie','valider les résultats des essais techniques','documenter les anomalies et les non conformités','accepter des écarts aux exigences du client','les contrôles de sécurité ne sont pas terminés','exiger des preuves de conformité et de recette','corriger les défauts avant validation','audit qualité et vérification des normes','réception avec des réserves techniques','tester le fonctionnement réel de la solution','le résultat ne répond pas aux critères d’acceptation']],
 ['risks','Risques et hypothèses','Quelle hypothèse critique pourrait se révéler fausse, et quel signal vous conduirait à reconsidérer cette décision ?',[
  'anticiper le risque de panne chez le prestataire','un fournisseur critique devient indisponible','nous manquons de données et les hypothèses sont incertaines','prévoir un plan de secours en cas de crise','un imprévu pourrait bloquer le projet','évaluer les conséquences et probabilité d’un aléa','dépendance à un seul partenaire','aucune alternative si le système tombe','les risques ne sont pas identifiés','l’équipe fait un pari sur la disponibilité','événement inattendu et crise opérationnelle','incertitude majeure et scénario alternatif','réduire la probabilité d’un incident','prévoir des mesures préventives pour limiter les conséquences','surveiller un signal avant le déclenchement de la crise']],
 ['resources','Ressources et équipe','Qui dispose réellement des ressources et compétences nécessaires, et quelle conséquence cette allocation aurait-elle sur les autres tâches ?',[
  'recruter deux opérateurs supplémentaires','réaffecter le personnel vers une autre mission','augmenter la charge de travail des collaborateurs','les compétences techniques manquent','un membre de l’équipe est absent','répartir les rôles et les responsabilités','organiser une formation pour les utilisateurs','planifier les effectifs disponibles','des heures supplémentaires pour les techniciens','réduire les moyens humains affectés','mobiliser une expertise externe','partager les ressources entre deux projets','former les opérateurs et renforcer les compétences','organiser le transfert de connaissances','réduire la surcharge des personnes disponibles']],
 ['stakeholders','Parties prenantes et communication','Quelles parties prenantes doivent être consultées ou informées avant cet arbitrage, et comment recueillerez-vous leurs attentes ?',[
  'informer le client de la décision','le sponsor et les métiers ne sont pas alignés','organiser une réunion de concertation','le comité de pilotage doit arbitrer ce désaccord','communiquer les changements aux parties prenantes','négocier avec les représentants du client','aucun retour des utilisateurs sur cette proposition','la direction doit valider et être informée','les interlocuteurs ne se parlent pas','recueillir les attentes des utilisateurs','améliorer la communication avec le partenaire','faire remonter la décision au responsable','faire approuver le changement par les décideurs','consulter les utilisateurs concernés par la modification','gérer une divergence entre les services']],
 ['scope','Périmètre et livrables','Comment ce choix modifie-t-il le périmètre et quels critères permettent de justifier la priorité donnée à un livrable ?',[
  'supprimer une fonctionnalité du périmètre','ajouter un nouveau besoin demandé par le client','reporter le livrable secondaire à plus tard','réviser les spécifications fonctionnelles','les exigences nouvelles changent la prestation','prioriser les fonctionnalités essentielles','inclure une option qui n’était pas prévue','livrer une version partielle du produit','modifier le contenu de la solution proposée','écarter des fonctionnalités secondaires','changer la portée du projet','les livrables attendus et les critères de réception','renoncer à une partie du contenu demandé','séparer besoins indispensables et options','modifier les résultats attendus de la livraison']],
 ['sustainability','Impact durable','Quels impacts environnementaux ou sociaux risquez-vous de déplacer ailleurs, et comment les mesurerez-vous ?',[
  'réduire les émissions de carbone du transport','augmenter la consommation énergétique','choisir des matériaux recyclés et durables','réduire les déchets générés par la production','limiter l’empreinte écologique de la solution','privilégier un fournisseur local pour limiter les kilomètres','calculer le bilan carbone et les émissions de CO2','consommer moins de ressources naturelles','améliorer la sobriété énergétique','réduire les emballages plastiques','prendre en compte la responsabilité sociale','évaluer l’impact environnemental de la logistique','émissions CO2 et multiplication des trajets en camion','limiter les kilomètres parcourus et les gaz à effet de serre','recyclabilité et réduction des plastiques']]
];
const stop=new Set('a au aux avec ce ces cet cette dans de des du elle en et ils il la le les leur lui nous on ou par pas pour que qui se ses son sur un une vous vrai sont est etre mais alors notre votre nos vos plus moins sa ca'.split(' '));
function features(text){
 const words=String(text||'').slice(0,2400).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]+/g)||[];
 const out=new Map();const add=(k,v)=>out.set(k,(out.get(k)||0)+v);
 const kept=words.filter(w=>w.length>=3&&!stop.has(w));
 for(let i=0;i<kept.length;i++){
  const w=kept[i];add('w:'+w,2.4);if(i+1<kept.length)add('p:'+w+' '+kept[i+1],1.2);
  const wrapped='^'+w+'$';
  for(let n=3;n<=4;n++)for(let j=0;j<=wrapped.length-n;j++)add('c:'+wrapped.slice(j,j+n),.32);
 }
 return out;
}
const docs=themes.flatMap((x,index)=>x[3].map(text=>({index,counts:features(text)})));
const df=new Map();for(const d of docs)for(const k of d.counts.keys())df.set(k,(df.get(k)||0)+1);
const idf=new Map([...df].map(([k,v])=>[k,Math.log((1+docs.length)/(1+v))+1]));
function vector(counts){
 const v=new Map();let norm=0;for(const [k,n] of counts){const weight=idf.get(k);if(!weight)continue;const z=Math.log1p(n)*weight;v.set(k,z);norm+=z*z}
 if(norm)for(const [k,z] of v)v.set(k,z/Math.sqrt(norm));return v;
}
const refs=docs.map(d=>({...d,vec:vector(d.counts)}));
const centers=themes.map((_,i)=>{const sum=new Map();for(const r of refs.filter(d=>d.index===i))for(const [k,w] of r.vec)sum.set(k,(sum.get(k)||0)+w);let norm=0;for(const w of sum.values())norm+=w*w;if(norm)for(const [k,w] of sum)sum.set(k,w/Math.sqrt(norm));return sum});
const dot=(a,b)=>{let n=0;for(const[k,v]of a)n+=v*(b.get(k)||0);return n};
const clean=s=>String(s||'').trim().slice(0,800);
function classify(decision,justification=''){
 const query=vector(features(clean(decision)+' '+clean(justification)));
 if(!query.size)return [];
 const ranked=themes.map(([id,label,question],i)=>{
  let nearest=0;for(const r of refs)if(r.index===i)nearest=Math.max(nearest,dot(query,r.vec));
  return {id,label,question,score:.6*nearest+.4*dot(query,centers[i])};
 }).sort((a,b)=>b.score-a.score);
 // Unknown input: do not claim a theme if there is insufficient match.
 return ranked.filter((x,i)=>i===0?x.score>=.105:i<3&&x.score>=.11&&x.score>=ranked[0].score*.6);
}
function coachClassified(raw={}){
 const base=coachWithRules(raw); const decision=clean(raw.decision);if(!decision)return base;
 const scores=classify(decision,raw.justification);
 if(!scores.length)return {...base,label:'Règles locales · thème non reconnu',error:'Vigie n’a pas identifié de thème avec assez de similarité. Les contrôles objectifs restent disponibles.'};
 const questions=scores.slice(0,2).map(x=>x.question);
 return {...base,mode:'local-ai',label:'IA de classification locale · non générative',model:'vigie-classifier-fr-v1',aiText:questions[0],aiQuestions:questions,semanticThemes:scores.map(({id,label,score})=>({id,label,similarity:Math.round(score*1000)/1000})),questions:[...questions,...base.questions.filter(x=>!questions.includes(x))].slice(0,6)};
}
const classifierInfo={version:'1.0',examples:docs.length,themeCount:themes.length};

 global.PP = global.PP || {};
 global.PP.vigieClassifier=Object.freeze({classify,coachClassified,coachWithRules,classifierInfo});
})(typeof window!=="undefined"?window:globalThis);
