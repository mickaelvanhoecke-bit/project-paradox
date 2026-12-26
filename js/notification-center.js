/* Adaptation navigateur classique du centre ; aucun abonnement ni réseau. */
(function(global){
"use strict";
/** Project Paradox — notifications de prototype. Aucun réseau ni service payant. */
const KINDS=Object.freeze({
  crise:{label:"Crise",icon:"!",className:"crise"},
  message:{label:"Message",icon:"✉",className:"message"},
  phase:{label:"Phase",icon:"↻",className:"phase"},
  decision:{label:"Décision",icon:"✓",className:"decision"}
});
const NOTIFICATION_KINDS=KINDS;
const plain=(value,limit)=>typeof value==="string"?value.trim().slice(0,limit):"";
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(value);
const bounded=(value,defaultValue,min,max)=>Number.isInteger(value)?Math.min(max,Math.max(min,value)):defaultValue;
const dateMillis=value=>{
  if(typeof value==="number")return Number.isFinite(value)&&Math.abs(value)<=8.64e15?value:null;
  if(typeof value==="string"){const n=Date.parse(value);return Number.isFinite(n)?n:null;}
  return null;
};

/**
 * Store uniquement en mémoire. Un scope représente un contexte autorisé de prototype
 * (promotion/équipe/acteur). Aucun contenu réel n'est accepté par défaut.
 * IMPORTANT : la vérification d'audience réelle appartient au serveur en production.
 */
function createNotificationStore({scope="atelier-demo",maxItems=100,now=()=>Date.now(),allowReal=false}={}){
  if(!validId(scope))throw new TypeError("Scope de notification invalide.");
  maxItems=bounded(maxItems,100,1,500);
  let entries=[],serial=0;
  let seen=new Set(),listeners=new Set();
  const maxSeen=Math.max(1000,maxItems*10);
  const errors=[];
  function snapshot(){return Object.freeze(entries.map(x=>Object.freeze({...x})))}
  function unread(){return entries.reduce((n,x)=>n+!x.read,0)}
  function remember(id){seen.add(id);if(seen.size>maxSeen)seen.delete(seen.values().next().value)}
  function notify(change){const view=snapshot();for(const sub of listeners){try{sub(view,change);}catch(error){errors.push(error);if(errors.length>5)errors.shift();}}}
  function publish(event){
    if(!event||typeof event!=="object"||!validId(event.id)||!Object.hasOwn(KINDS,event.type)||event.scope!==scope)return false;
    if(!allowReal&&event.demo!==true)return false;
    if(seen.has(event.id))return false;
    const title=plain(event.title,140),body=plain(event.body,1200);
    if(!title||!body)return false;
    const createdAt=dateMillis(event.createdAt)??dateMillis(now())??Date.now();
    const item={id:event.id,type:event.type,title,body,createdAt,demo:event.demo===true,read:false,serial:++serial};
    remember(item.id);
    entries=[item,...entries].sort((a,b)=>b.createdAt-a.createdAt||b.serial-a.serial).slice(0,maxItems);
    notify({type:"publish",item:Object.freeze({...item})});
    return true;
  }
  function markRead(id){let changed=false;entries=entries.map(x=>x.id===id&&!x.read?(changed=true,{...x,read:true}):x);if(changed)notify({type:"read",id});return changed}
  function markAllRead(){const n=unread();if(n){entries=entries.map(x=>x.read?x:{...x,read:true});notify({type:"read-all"});}return n}
  function dismiss(id){const n=entries.length;entries=entries.filter(x=>x.id!==id);if(entries.length!==n)notify({type:"dismiss",id});return n!==entries.length}
  function clearRead(){const n=entries.length;entries=entries.filter(x=>!x.read);const removed=n-entries.length;if(removed)notify({type:"clear-read"});return removed}
  function reset(){const changed=entries.length>0;entries=[];seen.clear();if(changed)notify({type:"reset"})}
  function subscribe(fn){if(typeof fn!=="function")throw TypeError("Abonné invalide.");listeners.add(fn);return()=>listeners.delete(fn)}
  function filter(mode="all",kind="all"){return Object.freeze(snapshot().filter(x=>(mode!=="unread"||!x.read)&&(kind==="all"||x.type===kind)))}
  return Object.freeze({scope,publish,markRead,markAllRead,dismiss,clearRead,unread,snapshot,filter,subscribe,reset});
}

/**
 * Notifications système OPTIONNELLES, UNIQUEMENT quand la page est visible.
 * Cette façade ne fait jamais de demande de permission automatique.
 * Le contenu n'est pas transmis (titre/texte génériques), y compris hors navigation.
 * Ne promet pas de push ni service worker.
 */
function createForegroundNotificationGate({platform=globalThis,doc=platform.document}={}){
  let enabled=false,requesting=null;
  function support(){const N=platform.Notification;return Boolean(platform.isSecureContext===true&&typeof N==="function"&&typeof N.requestPermission==="function")}
  function permission(){if(!support())return "unsupported";const p=platform.Notification.permission;return ["granted","denied","default"].includes(p)?p:"default"}
  async function enableFromUserGesture(){
    if(!support())return "unsupported";
    if(permission()==="denied"){enabled=false;return "denied"}
    if(permission()==="granted"){enabled=true;return "granted"}
    // Called only from the user's explicit button handler by the UI below.
    if(requesting)return requesting;
    // Invoke requestPermission synchronously within this gesture; normalize rejection afterward.
    let pending;try{pending=platform.Notification.requestPermission()}catch{enabled=false;return "error"}
    requesting=Promise.resolve(pending).then(p=>{enabled=p==="granted";return enabled?"granted":p==="denied"?"denied":"default"},()=>{enabled=false;return "error"}).finally(()=>{requesting=null});
    return requesting;
  }
  function disable(){enabled=false}
  function isEnabled(){return enabled&&permission()==="granted"}
  function show(){
    if(!isEnabled()||doc?.visibilityState!=="visible")return {shown:false,reason:"inactive"};
    try{
      const notification=new platform.Notification("Project Paradox",{
        body:"Un nouvel événement est disponible dans Project Paradox.",tag:"project-paradox-prototype",silent:true
      });
      // No automatic focus/navigation and no private text on the lock screen.
      return {shown:true,notification};
    }catch{enabled=false;return {shown:false,reason:"constructor-unavailable"}}
  }
  return Object.freeze({support,permission,enableFromUserGesture,disable,isEnabled,show});
}

const formatDate=(value)=>{
  try{return new Intl.DateTimeFormat("fr-FR",{dateStyle:"short",timeStyle:"short"}).format(new Date(value))}
  catch{return "Date indisponible"}
};
let nextInstance=0;

/**
 * Insère un centre autonome dans un élément de la page, sans innerHTML.
 * Exemple: const notifications=mountNotificationCenter(document.querySelector(".top"),{scope:"atelier-demo"});
 * Le centre est non modal : Tab conserve sa navigation normale ; Échap ferme.
 */
function mountNotificationCenter(mount,{scope="atelier-demo",maxItems=100,store=createNotificationStore({scope,maxItems}),platform=globalThis,description="Événements observés dans cette page",showSystemSettings=false,emptyText="Aucune notification locale.",serverBacked=false}={}){
  if(!mount?.ownerDocument)throw new TypeError("Point de montage DOM invalide.");
  const doc=mount.ownerDocument,uid="pp-notifications-"+(++nextInstance),labelId=uid+"-title";
  const gate=createForegroundNotificationGate({platform,doc});
  const el=(tag,cls="",content="")=>{const node=doc.createElement(tag);if(cls)node.className=cls;if(content)node.textContent=content;return node};
  const button=(cls,text,title)=>{const b=el("button",cls,text);b.type="button";if(title)b.setAttribute("aria-label",title);return b};
  const root=el("div","pp-notifications");
  root.dataset.scope=store.scope;
  const bell=button("ppn-bell","","Notifications");
  bell.setAttribute("aria-expanded","false");bell.setAttribute("aria-controls",uid);
  const bellIcon=el("span","ppn-bell-icon","");bellIcon.setAttribute("aria-hidden","true");
  const ns="http://www.w3.org/2000/svg";
  const svg=doc.createElementNS(ns,"svg");svg.setAttribute("width","23");svg.setAttribute("height","23");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("aria-hidden","true");
  const path=doc.createElementNS(ns,"path");path.setAttribute("d","M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4");path.setAttribute("stroke","currentColor");path.setAttribute("stroke-width","1.8");path.setAttribute("stroke-linecap","round");path.setAttribute("stroke-linejoin","round");svg.append(path);bellIcon.append(svg);
  const count=el("span","ppn-count","0");count.setAttribute("aria-hidden","true");count.hidden=true;bell.append(bellIcon,count);
  const panel=el("section","ppn-panel");panel.id=uid;panel.hidden=true;panel.setAttribute("aria-labelledby",labelId);
  const head=el("div","ppn-head");
  const titles=el("div","ppn-title-wrap");const title=el("h2","ppn-title","Notifications");title.id=labelId;
  const local=el("p","ppn-subtitle",description);titles.append(title,local);
  const close=button("ppn-icon-button","×","Fermer les notifications");head.append(titles,close);
  const actions=el("div","ppn-actions");const readAll=button("ppn-action",serverBacked?"Marquer la liste lue":"Tout marquer lu");const clear=button("ppn-action",serverBacked?"Masquer les lues de la liste":"Effacer les lues");actions.append(readAll,clear);
  const filters=el("div","ppn-filters");
  const filterLabel=el("label","ppn-label","État");
  const statusFilter=el("select","ppn-select");statusFilter.id=uid+"-filter";filterLabel.htmlFor=statusFilter.id;
  for(const [value,text] of [["all","Toutes"],["unread","Non lues"]]){const opt=el("option","",text);opt.value=value;statusFilter.append(opt)}
  const kindLabel=el("label","ppn-label","Type");const kindFilter=el("select","ppn-select");kindFilter.id=uid+"-kind";kindLabel.htmlFor=kindFilter.id;
  for(const [value,text] of [["all","Tous types"],...Object.entries(KINDS).map(([v,k])=>[v,k.label])]){const opt=el("option","",text);opt.value=value;kindFilter.append(opt)}
  const f1=el("div","ppn-field"),f2=el("div","ppn-field");f1.append(filterLabel,statusFilter);f2.append(kindLabel,kindFilter);filters.append(f1,f2);
  const list=el("ul","ppn-list");list.setAttribute("aria-label","Liste des notifications");
  const empty=el("p","ppn-empty",emptyText);empty.hidden=true;
  const settings=el("div","ppn-settings");
  const system=button("ppn-system","Activer les alertes système (optionnel)");
  const systemHelp=el("p","ppn-help","Alertes facultatives, uniquement quand cette page est visible. Aucun push en arrière-plan.");
  const sysStatus=el("p","ppn-help");sysStatus.setAttribute("role","status");sysStatus.setAttribute("aria-live","polite");
  settings.append(system,systemHelp,sysStatus);
  const live=el("span","ppn-sr");live.setAttribute("role","status");live.setAttribute("aria-live","polite");live.setAttribute("aria-atomic","true");
  panel.append(head,actions,filters,list,empty);if(showSystemSettings)panel.append(settings);root.append(bell,panel,live);mount.append(root);
  let destroyed=false;
  function renderSystem(){
    const available=gate.support(),permission=gate.permission(),on=gate.isEnabled();
    system.disabled=!available||permission==="denied";
    system.textContent=on?"Désactiver les alertes système":"Activer les alertes système (optionnel)";
    if(!available)sysStatus.textContent="Alertes système indisponibles sur cet appareil. Le centre intégré reste actif.";
    else if(permission==="denied")sysStatus.textContent="Permission refusée. Les notifications intégrées restent actives.";
    else if(on)sysStatus.textContent="Alertes système autorisées pour cette page visible.";
    else sysStatus.textContent="Alertes système désactivées. Les notifications intégrées restent actives.";
  }
  function updateCount(){
    const n=store.unread();count.textContent=n>99?"99+":String(n);count.hidden=n===0;
    bell.setAttribute("aria-label",n?"Notifications, "+n+(n===1?" non lue":" non lues"):"Notifications, aucune non lue");
    readAll.disabled=n===0;clear.disabled=!store.snapshot().some(x=>x.read);
    live.textContent=n===0?"Notifications : aucune non lue.":n+(n===1?" notification non lue.":" notifications non lues.");
  }
  function renderList(){
    const active=doc.activeElement;
    const restoreId=active?.dataset?.notificationAction;
    list.replaceChildren();
    const visible=store.filter(statusFilter.value,kindFilter.value);
    empty.hidden=visible.length>0;
    empty.textContent=store.snapshot().length===0?emptyText:"Aucun événement ne correspond à ces filtres.";
    for(const n of visible){
      const k=KINDS[n.type],li=el("li","ppn-item"+(n.read?" ppn-read":" ppn-unread"));
      const marker=el("span","ppn-symbol ppn-symbol-"+k.className,k.icon);marker.setAttribute("aria-hidden","true");
      const content=el("div","ppn-content");
      const meta=el("div","ppn-meta");const kind=el("span","ppn-kind",k.label);meta.append(kind);
      if(n.demo)meta.append(el("span","ppn-demo-label","Fictif"));
      if(!n.read)meta.append(el("span","ppn-new","Non lue"));
      const itemTime=el("time","ppn-time",formatDate(n.createdAt));itemTime.dateTime=new Date(n.createdAt).toISOString();
      const itemTitle=el("p","ppn-item-title",n.title),body=el("p","ppn-body",n.body);
      content.append(meta,itemTitle,body,itemTime);
      const itemActions=el("div","ppn-item-actions");
      if(!n.read){const b=button("ppn-icon-button","✓","Marquer comme lue : "+n.title);b.dataset.notificationAction=n.id+":read";b.addEventListener("click",()=>store.markRead(n.id));itemActions.append(b)}
      const x=button("ppn-icon-button","×","Masquer : "+n.title);x.dataset.notificationAction=n.id+":dismiss";x.addEventListener("click",()=>store.dismiss(n.id));itemActions.append(x);
      li.append(marker,content,itemActions);list.append(li);
    }
    if(restoreId){
      const target=[...list.querySelectorAll("button[data-notification-action]")].find(b=>b.dataset.notificationAction===restoreId);
      (target||statusFilter).focus({preventScroll:true});
    }
  }
  function render(){updateCount();renderList();renderSystem()}
  function isOpen(){return !panel.hidden}
  function open(){if(destroyed)return;panel.hidden=false;bell.setAttribute("aria-expanded","true");close.focus({preventScroll:true});render()}
  function shut({restoreFocus=true}={}){if(!isOpen())return;panel.hidden=true;bell.setAttribute("aria-expanded","false");if(restoreFocus)bell.focus({preventScroll:true})}
  const onBell=()=>isOpen()?shut():open();
  const onClose=()=>shut();
  const onDocClick=event=>{const inside=root.contains(event.target)||event.composedPath?.().includes(root);if(isOpen()&&!inside)shut({restoreFocus:false})};
  const onEscape=event=>{if(event.key==="Escape"&&isOpen()){event.preventDefault();shut()}};
  const onSystem=async()=>{
    if(gate.isEnabled()){gate.disable();renderSystem();return}
    const result=await gate.enableFromUserGesture();if(destroyed)return;renderSystem();
    if(result==="error")sysStatus.textContent="Demande indisponible. Le centre intégré reste actif.";
  };
  bell.addEventListener("click",onBell);close.addEventListener("click",onClose);
  statusFilter.addEventListener("change",renderList);kindFilter.addEventListener("change",renderList);
  readAll.addEventListener("click",()=>store.markAllRead());clear.addEventListener("click",()=>store.clearRead());
  system.addEventListener("click",onSystem);doc.addEventListener("click",onDocClick);doc.addEventListener("keydown",onEscape);
  const unsub=store.subscribe((_items,change)=>{
    render();
    if(showSystemSettings&&change.type==="publish"){
      const result=gate.show();if(result.reason==="constructor-unavailable"){
        renderSystem();sysStatus.textContent="Alertes système non prises en charge ici. Centre intégré disponible.";
      }
    }
  });
  render();
  function destroy(){if(destroyed)return;destroyed=true;gate.disable();unsub();doc.removeEventListener("click",onDocClick);doc.removeEventListener("keydown",onEscape);root.remove()}
  return Object.freeze({
    store,publish:event=>store.publish(event),open,close:shut,isOpen,destroy,
    /** Réinitialiser lors d’un changement de contexte ; pas de stockage partagé. */
    reset:()=>store.reset()
  });
}

global.PPNotificationUI=Object.freeze({createNotificationStore,mountNotificationCenter,createForegroundNotificationGate,NOTIFICATION_KINDS});
})(window);
