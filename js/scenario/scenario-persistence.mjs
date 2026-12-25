// GM-only persistence adapter. No source file, extracted raw text or unclassified lines cross the network.
const copy=v=>JSON.parse(JSON.stringify(v));
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const privateConfig=s=>Object.fromEntries(['schemaVersion','title','context','objectives','constraints','phases','indicators','events'].map(k=>[k,copy(s[k])]));
export const publicProjection=s=>({schemaVersion:'1.0',title:s.title,objectives:copy(s.objectives),constraints:copy(s.constraints),phases:s.phases.map(p=>({id:p.id,title:p.title})),indicators:s.indicators.map(i=>({id:i.id,title:i.title,unit:i.unit}))});
export const toLocalDraft=s=>({...copy(s),source:{type:'text',fileName:'',pages:0,textChars:0},unclassified:[]});
export function createScenarioPersistence(sb){
  const checked=({data,error})=>{if(error)throw new Error(error.message||'Opération indisponible');return data};
  return {
    async list(){return checked(await sb.from('pp_scenario_versions').select('id,scenario_id,version,created_at,title:config->>title').order('created_at',{ascending:false}).limit(100))||[]},
    async load(id){return checked(await sb.from('pp_scenario_versions').select('id,scenario_id,version,config').eq('id',id).single())},
    async save(s,base,request){return checked(await sb.rpc('pp_save_scenario_version',{p_scenario_id:base?.scenarioId??null,p_expected_version:base?.version??0,p_request_id:request,p_config:privateConfig(s)}))},
    async prepare(saved,projection,name,budget,count,request){return checked(await sb.rpc('pp_prepare_scenario_session',{p_version_id:saved.versionId,p_public:projection,p_name:name,p_budget:budget,p_count:count,p_request_id:request}))}
  };
}
export function mountPersistencePanel(root,{api,canUse,getApproved,loadDraft,onPrepared=()=>{}}){
 const doc=root.ownerDocument;let base=null,saved=null,savedConfig=null,saveRequest=null,prepareRequest=null,prepareKey='',busy=false,epoch=0;
 const e=(tag,txt,cls)=>{let n=doc.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
 const b=(title,fn)=>{const n=e('button',title,'btn btn-glass btn-sm');n.type='button';n.onclick=fn;return n};
 const label=(title,input)=>{const l=e('label',title);l.append(input);return l};
 const status=e('p','Versions privées conservées dans Supabase. Seul un GM peut les relire.','muted-text');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const save=b('Enregistrer une version privée',()=>run(async active=>{const s=getApproved();if(!s)return;saveRequest??=crypto.randomUUID();const result=await api.save(s,base,saveRequest);if(!active())return;base=saved=result;savedConfig=privateConfig(s);saveRequest=null;prepareRequest=null;confirm.checked=false;status.textContent=`Version ${saved.version} enregistrée. Aucune promotion modifiée.`;update()}));
 const reload=b('Actualiser les versions',()=>run(async active=>{const list=await api.list();if(!active())return;versions.replaceChildren(e('option','Choisir une version'));versions.firstChild.value='';for(const v of list){const opt=e('option',`${v.title||'Scénario'} · v${v.version}`);opt.value=v.id;versions.append(opt)}status.textContent=`${list.length} version(s) privée(s).`}));
 const versions=e('select');versions.append(e('option','Actualiser pour afficher les versions'));versions.firstChild.value='';versions.onchange=update;
 const open=b('Ouvrir',()=>run(async active=>{const id=versions.value;if(!id)return;const data=await api.load(id);if(!active())return;setNew();base=saved={scenarioId:data.scenario_id,versionId:data.id,version:data.version};savedConfig=copy(data.config);loadDraft(toLocalDraft(data.config));status.textContent=`Version ${data.version} ouverte. Approuvez-la avant de préparer une promotion.`;update()}));
 const preview=e('div',undefined,'ppf-public-preview');const name=e('input');name.type='text';name.maxLength=160;name.placeholder='Nom de la promotion';const budget=e('input');budget.type='number';budget.value='100000';budget.min='10000';budget.max='100000000';const count=e('input');count.type='number';count.value='7';count.min='1';count.max='12';const confirm=e('input');confirm.type='checkbox';
 const prepare=b('Préparer une nouvelle promotion (brouillon)',()=>run(async active=>{if(!saved||!confirm.checked||!savedConfig)return;const n=name.value.trim(),p=Number(budget.value),c=Number(count.value);if(!n||!Number.isFinite(p)||p<10000||p>1e8||!Number.isInteger(c)||c<1||c>12){status.textContent='Vérifiez nom, budget et nombre d’équipes.';return}const projection=publicProjection(savedConfig);const key=JSON.stringify([saved.versionId,n,p,c]);if(key!==prepareKey){prepareKey=key;prepareRequest=crypto.randomUUID()}const session=await api.prepare(saved,projection,n,p,c,prepareRequest);if(!active())return;confirm.checked=false;status.textContent='Promotion préparée en attente. Lancement bloqué : moteur générique à valider.';update();await onPrepared(session)}));
 for(const field of [name,budget,count])field.oninput=()=>{confirm.checked=false;update()};confirm.onchange=update;
 const help=e('p','Les données PDF brutes, le nom du fichier et les informations non classées ne sont pas sauvegardés. Classez les éléments importants dans les zones privées du scénario avant enregistrement.','muted-text');
 const pubHelp=e('p','Relisez la vue ci-dessous : ces champs seront accessibles aux équipes de cette promotion et aux Candides actifs. Aucun événement, contexte, description, seuil ni document source n’est inclus. La promotion créée reste en brouillon non lançable.','muted-text');
 const controls=e('div',undefined,'item-actions-row');controls.append(reload,versions,open,save);
 const pub=e('section',undefined,'ppf-section');pub.append(e('h4','Projection participants'),pubHelp,preview,label('Nom de la promotion',name),label('Budget initial par équipe (€)',budget),label('Nombre d’équipes (1–12)',count),label(' J’ai relu cette projection et accepte de la rendre accessible aux participants autorisés.',confirm),prepare);
 root.append(e('h3','Versions enregistrées'),help,controls,status,pub);
 function setNew(){base=null;saved=null;savedConfig=null;saveRequest=null;prepareRequest=null;prepareKey='';confirm.checked=false}
 function currentMatches(){const approved=getApproved();return approved&&savedConfig&&JSON.stringify(canonical(privateConfig(approved)))===JSON.stringify(canonical(savedConfig))}
 function update(){const can=canUse()&&!busy,approved=getApproved(),matches=currentMatches();save.disabled=!can||!approved||!!matches;reload.disabled=!can;versions.disabled=!can;open.disabled=!can||!versions.value;pub.hidden=!matches;for(const x of [name,budget,count,confirm])x.disabled=!can||!matches;prepare.disabled=!can||!matches||!confirm.checked;if(!matches){confirm.checked=false;preview.replaceChildren();return;}const p=publicProjection(savedConfig);preview.replaceChildren(e('strong',p.title));for(const [title,values] of [['Objectifs',p.objectives],['Contraintes',p.constraints],['Phases',p.phases.map(x=>x.title)],['Indicateurs',p.indicators.map(x=>x.title+(x.unit?' ('+x.unit+')':''))]]){const list=e('ul');for(const v of values)list.append(e('li',v));preview.append(e('h5',title),list)}}
 async function run(fn){if(!canUse()||busy)return;busy=true;const token=epoch;update();try{await fn(()=>token===epoch&&canUse())}catch(err){if(token===epoch&&canUse())status.textContent='Opération non confirmée : '+String(err?.message||err)}finally{if(token===epoch){busy=false;update()}}}
 update();return {update,reset(){epoch++;busy=false;setNew();update()},onEdited(){saveRequest=null;confirm.checked=false;update()},dispose(){epoch++;root.replaceChildren();setNew()}};
}
