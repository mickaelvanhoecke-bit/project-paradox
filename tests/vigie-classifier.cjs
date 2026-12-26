const assert=require('node:assert/strict');
require('../js/vigie-local.js');
const {classify,coachClassified,classifierInfo}=globalThis.PP.vigieClassifier;
const cases=[
 ['budget','La facture de la prestation externe alourdit nos charges'],
 ['budget','Nous envisageons un investissement plus rentable pour réduire le coût de revient'],
 ['budget','Le devis négocié est trop élevé pour notre enveloppe'],
 ['planning','Nous devons avancer la date de démarrage malgré le décalage des tâches'],
 ['planning','Deux étapes doivent être réalisées simultanément pour gagner du temps'],
 ['planning','Le chemin critique compromet notre échéance contractuelle'],
 ['quality','Le produit n’a pas satisfait les critères de recette'],
 ['quality','Nous renonçons aux essais alors que plusieurs défauts subsistent'],
 ['quality','La conformité du matériel aux normes doit être démontrée'],
 ['risks','Cette dépendance externe expose le projet à un arrêt imprévu'],
 ['risks','Si notre partenaire livre trop tard, quelle alternative avons-nous ?'],
 ['risks','Nous anticipons une panne possible de l’infrastructure'],
 ['resources','Faut-il mobiliser une compétence technique que personne ne possède ?'],
 ['resources','La formation des nouveaux employés est indispensable'],
 ['resources','Le technicien est surchargé et ses collègues pourraient l’assister'],
 ['stakeholders','Le sponsor n’a pas été consulté lors de la décision'],
 ['stakeholders','Prévoir un échange entre direction, utilisateurs et chef de projet'],
 ['stakeholders','Le désaccord entre les métiers doit être arbitré par le comité'],
 ['scope','Les utilisateurs souhaitent une extension fonctionnelle non prévue'],
 ['scope','Reporter le développement du module complémentaire'],
 ['scope','Les livrables prioritaires doivent passer avant les options'],
 ['sustainability','Notre empreinte carbone augmenterait avec les transports routiers'],
 ['sustainability','Choisir une solution avec moins de consommation d’énergie'],
 ['sustainability','Les nouveaux emballages sont-ils recyclables et responsables ?']
];
let hits=0,top2=0;
for(const [expected,text] of cases){
 const r=classify(text); const ok=r[0]?.id===expected;hits+=ok;top2+=r.slice(0,2).some(x=>x.id===expected);console.log(ok?'PASS':'MISS',expected,r.map(x=>x.id+':'+x.score.toFixed(2)).join(', '));
}
assert.ok(hits>=19, `top-1 too low ${hits}`);
assert.ok(top2>=21, `top-2 too low ${top2}`);
assert.deepEqual(classify('xylophone azerty inconnu'),[]);
assert.equal(coachClassified({decision:'xylophone azerty inconnu'}).mode,'rules');
assert.equal(coachClassified({decision:''}).mode,'rules');
const a=coachClassified({decision:'Le budget est dépassé',indicators:[{name:'budget',current:140000,target:120000,direction:'max'}]});
assert.equal(a.mode,'local-ai');assert.ok(a.checks.some(c=>c.id==='threshold:budget'&&c.status!=='ok'));assert.ok(a.aiQuestions.length);
const b=coachClassified({decision:'Nous retirons une fonctionnalité du périmètre'});
assert.notEqual(a.aiText,b.aiText);
assert.equal(classifierInfo.examples,120);
const t=performance.now();for(let i=0;i<350;i++)coachClassified({decision:cases[i%24][1],justification:'Le choix doit être vérifié avant de décider.'});console.log('RESULT',classifierInfo,hits+'/'+cases.length,'top2',top2+'/'+cases.length,'350 analyses ms',Math.round(performance.now()-t));
