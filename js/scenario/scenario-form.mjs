/* Structured scenario editor. JSON remains an internal representation. */
const copy = v => JSON.parse(JSON.stringify(v));
const sections = {objectives:'Objectifs',constraints:'Contraintes',phases:'Phases',indicators:'Indicateurs',events:'Événements',unclassified:'Informations à classer'};
const singular = {objectives:'un objectif', constraints:'une contrainte',phases:'une phase',indicators:'un indicateur',events:'un événement',unclassified:'une information'};
const cap = {objectives:200,constraints:200,phases:250,indicators:250,events:250,unclassified:4000};
let instance=0;
export function mountScenarioForm(root,{validator=()=>({ok:true,errors:[],warnings:[]}),onChange=()=>{}}={}) {
  const doc=root.ownerDocument; const serial='pp-form-'+(++instance);let state=null, disabled=false, seq=0, status, sectionsRoot, sectionViews={};
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const button=(text,action,handler)=>{const b=el('button','ppf-button',text);b.type='button';b.dataset.action=action;b.addEventListener('click',handler);return b};
  const wrapper=el('div','ppf');root.replaceChildren(wrapper);
  function get(){return state?copy(state):null}
  function feedback(notify=true){if(!state)return;const result=validator(get());status.replaceChildren(el('strong',result.ok?'ppf-valid':'ppf-invalid',result.ok?'Scénario prêt pour relecture':'Des éléments sont à corriger'));
    if(result.errors?.length){const list=el('ul','ppf-errors');for(const error of result.errors)list.append(el('li',null,String(error)));status.append(list)}
    if(notify)onChange(get(),result);return result}
  function field(parent,label,value,onInput,{type='text',max,options,key,path,placeholder,minValue,maxValue,step}={}){
    const group=el('div','ppf-field');const input=el(type==='textarea'?'textarea':type==='select'?'select':'input');const id=serial+'-'+(++seq);input.id=id;input.dataset.field=key||'';if(path)input.dataset.path=path;
    const caption=el('label',null,label);caption.htmlFor=id;group.append(caption);
    if(type==='select'){for(const option of options||[]){const node=el('option',null,option.label);node.value=option.value;input.append(node)}}
    else if(type==='textarea'){input.rows=3}else{input.type=type;if(type==='number'){input.step=step??'any';if(minValue!==undefined)input.min=String(minValue);if(maxValue!==undefined)input.max=String(maxValue)}}
    if(max)input.maxLength=max;if(placeholder)input.placeholder=placeholder;input.value=value??'';input.disabled=disabled;
    input.addEventListener(type==='select'?'change':'input',()=>{if(disabled)return;onInput(type==='number'?(input.value===''?null:input.valueAsNumber):input.value);feedback()});group.append(input);parent.append(group);return input;
  }
  function uniqueId(key){let i=1,id;do{id=key.slice(0,-1)+'-'+i++}while(state[key].some(item=>item.id===id));return id}
  function refreshPhases(){const selectList=wrapper.querySelectorAll('select[data-field="phaseId"]');for(const input of selectList){const i=Number(input.dataset.path.split('.')[1]);const current=state.events[i]?.phaseId??'';input.replaceChildren();for(const option of phaseOptions()){const n=el('option',null,option.label);n.value=option.value;input.append(n)}input.value=current}}
  function phaseOptions(){return [{value:'',label:'À définir / aucune phase'},...state.phases.map((p,i)=>({value:p.id,label:p.title.trim()||'Phase '+(i+1)}))]}
  function newItem(key){if(['objectives','constraints','unclassified'].includes(key))return '';const base={id:uniqueId(key),title:'',description:''};if(key==='indicators')return {...base,unit:'',initialValue:null,target:null,direction:null};if(key==='events')return {...base,phaseId:null};return base}
  function renderSection(key){const {body,count,add}=sectionViews[key];const arr=state[key];count.textContent=String(arr.length);add.disabled=disabled||arr.length>=cap[key];body.replaceChildren();if(!arr.length)body.append(el('p','ppf-empty','Aucun élément.'));
    arr.forEach((value,i)=>{const row=el('div','ppf-row');const rowHead=el('div','ppf-rowhead');rowHead.append(el('strong',null,`${sections[key]} · ${i+1}`));const remove=button('Supprimer','remove-'+key,()=>{if(disabled)return;const old=arr[i];arr.splice(i,1);if(key==='phases'){for(const event of state.events)if(event.phaseId===old.id)event.phaseId=null}renderSection(key);if(key==='phases')refreshPhases();feedback()});remove.setAttribute('aria-label','Supprimer '+singular[key]+' '+(i+1));remove.disabled=disabled;rowHead.append(remove);row.append(rowHead);
      if(typeof value==='string'){field(row,'Texte',value,v=>arr[i]=v,{type:'textarea',max:8000,key,path:key+'.'+i});}
      else{
        const path=key+'.'+i;field(row,'Intitulé',value.title,v=>{value.title=v;if(key==='phases')refreshPhases()},{max:180,key:'title',path:path+'.title'});
        field(row,'Description',value.description,v=>value.description=v,{type:'textarea',max:20000,key:'description',path:path+'.description'});
        if(key==='phases')field(row,'Durée indicative (minutes, facultatif)',value.durationMinutes,v=>{if(v===null)delete value.durationMinutes;else value.durationMinutes=v},{type:'number',key:'durationMinutes',path:path+'.durationMinutes',minValue:1,maxValue:1440,step:'1',placeholder:'Ex. 30'});
        if(key==='indicators'){
          const grid=el('div','ppf-grid');row.append(grid);
          field(grid,'Unité',value.unit,v=>value.unit=v,{max:24,key:'unit',path:path+'.unit',placeholder:'€, %, jours…'});
          field(grid,'Valeur initiale',value.initialValue,v=>value.initialValue=v,{type:'number',key:'initialValue',path:path+'.initialValue'});
          field(grid,'Seuil cible',value.target,v=>value.target=v,{type:'number',key:'target',path:path+'.target'});
          field(grid,'Sens du seuil',value.direction,v=>value.direction=v||null,{type:'select',key:'direction',path:path+'.direction',options:[{label:'Sans seuil',value:''},{label:'Minimum à atteindre',value:'min'},{label:'Maximum à ne pas dépasser',value:'max'}]});
        }
        if(key==='events')field(row,'Phase de déclenchement',value.phaseId,v=>value.phaseId=v||null,{type:'select',key:'phaseId',path:path+'.phaseId',options:phaseOptions()});
      }
      body.append(row);
    });
  }
  function render(){wrapper.replaceChildren();sectionViews={};if(!state){wrapper.append(el('div','ppf-empty','Importe un PDF pour afficher les zones modifiables du scénario.'));return}
    const base=el('section','ppf-section');base.append(el('h3',null,'Identité du scénario'));field(base,'Titre du scénario',state.title,v=>state.title=v,{max:180,key:'title',path:'title'});field(base,'Contexte / besoin du client',state.context,v=>state.context=v,{type:'textarea',max:20000,key:'context',path:'context'});wrapper.append(base);
    sectionsRoot=el('div','ppf-sections');wrapper.append(sectionsRoot);
    for(const key of Object.keys(sections)){const section=el('section','ppf-section');const header=el('div','ppf-header');const h=el('h3',null,sections[key]);const count=el('span','ppf-count');h.append(count);header.append(h);const add=button('Ajouter '+singular[key],'add-'+key,()=>{if(disabled||state[key].length>=cap[key])return;state[key].push(newItem(key));renderSection(key);if(key==='phases')refreshPhases();feedback();sectionViews[key].body.lastElementChild?.querySelector('input,textarea,select')?.focus()});header.append(add);section.append(header);if(key==='unclassified')section.append(el('p','ppf-note','Ces informations extraites sont conservées : classe-les dans les rubriques appropriées avant de les retirer ici.'));if(key==='phases')section.append(el('p','ppf-note','Durée indicative facultative : elle préremplit le chronomètre, sans démarrage ni passage de phase automatique. Supprimer une phase désassocie ses événements, sans les supprimer.'));if(key==='indicators')section.append(el('p','ppf-note','Un seuil est facultatif. Si renseigné, sélectionne aussi son sens minimum ou maximum.'));if(key==='events')section.append(el('p','ppf-note','Événements réservés à la préparation du Maître du Jeu.'));const body=el('div','ppf-body');section.append(body);sectionsRoot.append(section);sectionViews[key]={body,count,add};renderSection(key)}
    const source=el('details','ppf-section');source.append(el('summary',null,'Document d’origine'));const meta=state.source||{};source.append(el('p','ppf-note',[meta.fileName||'Saisie manuelle',meta.pages?meta.pages+' page(s)':null,meta.textChars?meta.textChars+' caractères':null].filter(Boolean).join(' · ')));wrapper.append(source);
    status=el('div','ppf-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');wrapper.append(status);feedback(false);
  }
  return {setScenario(value){state=value?copy(value):null;render();return get()},getScenario:get,setDisabled(value){disabled=!!value;render()},validate(){return feedback(false)},destroy(){state=null;wrapper.remove()}};
}
