window.PP = window.PP || {};

// Only ephemeral account information. No passwords in localStorage, console or logs.
PP.adminState = { key: null, rows: [], credentials: [], busy: false, loaded: false, error: "", demoAccounts: new Map() };
PP.adminKey = () => [PP.authRouteVersion, PP.state.mode, PP.state.activeSession?.id].join(":");
PP.adminIsGM = () => PP.state.mode === "demo-gm" || (PP.state.mode === "live" && PP.state.profile?.role === "gm" && PP.state.profile.active !== false);
PP.adminClearCredentials = () => {
  PP.adminState.credentials = [];
  PP.userClearCredentials?.();
  const node=document.getElementById("admin-credentials-list"); if(node) node.replaceChildren();
  document.getElementById("admin-credentials")?.classList.add("hidden");
};
PP.adminButton = (text, fn, disabled=false) => {const button=document.createElement("button");button.type="button";button.className="btn btn-glass btn-sm";button.textContent=text;button.disabled=disabled;button.addEventListener("click",fn);return button;};
PP.adminElement = (tag,text,klass="") => {const node=document.createElement(tag);node.textContent=text;if(klass)node.className=klass;return node;};
PP.adminSyntheticPassword = () => "Aa1!"+Array.from(crypto.getRandomValues(new Uint8Array(16)), x=>x.toString(16).padStart(2,"0")).join("");
PP.invokeAdminUsers = async function (payload) {
  if (!PP.adminIsGM() || PP.state.mode !== "live" || !PP.state.activeSession) throw Error("Accès administrateur requis.");
  const {data,error}=await PP.state.supabase.functions.invoke("admin-users",{body:{...payload,session_id:PP.state.activeSession.id}});
  if(error) throw Error("L’administration n’est pas joignable. Vérifiez le serveur et actualisez.");
  if(data?.error) throw Error(data.error);
  return data;
};
PP.adminRenderCredentials = () => {
  const panel=document.getElementById("admin-credentials"),list=document.getElementById("admin-credentials-list");
  if(!panel || !list)return;
  list.replaceChildren();panel.classList.toggle("hidden",!PP.adminState.credentials.length);
  for(const entry of PP.adminState.credentials){
    const card=PP.adminElement("div","","item-card");
    card.append(PP.adminElement("strong",entry.team_name),PP.adminElement("p",entry.email),PP.adminElement("code",entry.password));
    const clip=PP.adminButton("Copier les identifiants",async()=>{try{await navigator.clipboard.writeText(`${entry.email}\n${entry.password}`);PP.showToast("Identifiants copiés pour cette équipe (pensez à vider le presse-papiers après remise).","info");}catch{PP.showToast("Copie indisponible : sélectionnez les identifiants manuellement.","error");}});
    card.append(clip);list.append(card);
  }
};
PP.adminRender = function () {
  const list=document.getElementById("gm-admin-users-list"),status=document.getElementById("admin-status"),all=document.getElementById("btn-admin-provision-all");
  if(!list||!status||!all)return;
  const m=PP.adminState;
  if(!PP.adminIsGM()||!PP.state.activeSession){list.replaceChildren();delete list.dataset.signature;status.textContent="Sélectionnez une promotion en tant que Maître du Jeu.";all.disabled=true;return;}
  if(PP.adminKey()!==m.key){list.replaceChildren();delete list.dataset.signature;status.textContent="Actualisez les comptes de cette promotion.";all.disabled=true;return;}
  status.textContent=m.busy?"Traitement en cours…":m.error||(!m.loaded?"Actualisez les comptes.":PP.state.mode==="demo-gm"?"Démo : les comptes et mots de passe ci-dessous sont fictifs.":`${m.rows.filter(r=>r.account).length}/${m.rows.length} équipes avec compte.`);
  all.disabled=m.busy||!m.loaded||!!m.error||!m.rows.some(r=>!r.account);
  const signature=JSON.stringify([m.key,m.busy,m.loaded,m.error,m.rows]);
  if(list.dataset.signature===signature)return;list.dataset.signature=signature;
  list.replaceChildren();
  for(const row of m.rows){
    const card=PP.adminElement("div","","item-card"),acct=row.account;
    card.append(PP.adminElement("h4",row.team_name),PP.adminElement("p",acct?(acct.status==="incomplete"?"Compte incomplet : intervention requise":`${acct.active?"● Actif":"● Suspendu"} · ${acct.email||""}`):"Aucun compte","muted-text"));
    const actions=PP.adminElement("div","","item-actions-row");
    if(!acct)actions.append(PP.adminButton("Générer le compte",()=>PP.adminMutate("provision_team_account",row.team_id),m.busy||!m.loaded));
    else if(acct.status!=="incomplete"){
      actions.append(PP.adminButton(acct.active?"Suspendre":"Réactiver",()=>{if(confirm(`${acct.active?"Suspendre":"Réactiver"} l’accès de ${row.team_name} ?`))PP.adminMutate("set_team_access",row.team_id,!acct.active);},m.busy),PP.adminButton("Nouveau mot de passe",()=>{if(confirm(`Générer un nouveau mot de passe pour ${row.team_name} ? L’ancien ne permettra plus de se reconnecter.`))PP.adminMutate("reset_team_password",row.team_id);},m.busy));
    }
    card.append(actions);list.append(card);
  }
};
PP.adminLoad = async function () {
  if(!PP.adminIsGM()||!PP.state.activeSession)return;
  const m=PP.adminState,key=PP.adminKey();
  if(m.busy)return;
  if(m.key!==key){PP.adminClearCredentials();m.rows=[];m.key=key;m.loaded=false;}
  m.busy=true;m.error="";PP.adminRender();
  try{
    const data=PP.state.mode==="demo-gm"?{teams:(PP.state.teams||[]).map(t=>({team_id:t.id,team_name:t.name,account:m.demoAccounts.get(`${PP.state.activeSession.id}:${t.id}`)||null}))}:await PP.invokeAdminUsers({action:"list_team_accounts"});
    if(key!==PP.adminKey())return;
    m.rows=data.teams||[];m.loaded=true;
  }catch(error){if(key===PP.adminKey()){m.error=error.message;m.loaded=false;}}
  finally{m.busy=false;PP.adminRender();}
};
PP.adminOne = async function(action,teamId,active,key) {
  const m=PP.adminState,row=m.rows.find(r=>r.team_id===teamId);if(!row||key!==PP.adminKey())return;
  let data;
  if(PP.state.mode==="demo-gm"){
    const demoKey=`${PP.state.activeSession.id}:${teamId}`;
    if(action==="set_team_access"){row.account.active=active;m.demoAccounts.set(demoKey,row.account);return;}
    if(action==="provision_team_account"&&row.account) return;
    const email=row.account?.email||`equipe.${teamId}@demo.invalid`;
    row.account={email,active:row.account?.active??true};m.demoAccounts.set(demoKey,row.account);
    data={team_id:teamId,team_name:row.team_name,email,password:PP.adminSyntheticPassword()};
  }else{
    data=await PP.invokeAdminUsers({action,team_id:teamId,active});
  }
  if(key!==PP.adminKey())return;
  if(data.password && !document.getElementById("gm-tab-admin")?.classList.contains("hidden")){m.credentials=m.credentials.filter(c=>c.team_id!==teamId);m.credentials.push(data);PP.adminRenderCredentials();}
};
PP.adminMutate = async function(action,teamId,active){
  const m=PP.adminState;if(m.busy||!m.loaded||!PP.adminIsGM()||m.key!==PP.adminKey())return;
  m.busy=true;m.error="";PP.adminRender();const key=m.key;
  try{await PP.adminOne(action,teamId,active,key);}catch(error){m.error=error.message;PP.showToast(m.error,"error");}
  finally{m.busy=false;if(key===PP.adminKey()){await PP.adminLoad();}else PP.adminClearCredentials();}
};
PP.adminProvisionAll = async function(){
  const m=PP.adminState;if(m.busy||!m.loaded||!PP.adminIsGM()||m.key!==PP.adminKey())return;
  const missing=m.rows.filter(r=>!r.account);if(!missing.length||!confirm(`Créer ${missing.length} compte(s) partagé(s) pour cette promotion ?`))return;
  const key=m.key,errors=[];m.busy=true;PP.adminRender();
  try{for(const r of missing){if(key!==PP.adminKey())break;try{await PP.adminOne("provision_team_account",r.team_id,undefined,key);}catch(error){errors.push(`${r.team_name}: ${error.message}`);}}}
  finally{m.busy=false;if(key===PP.adminKey()){await PP.adminLoad();if(errors.length){m.error=errors.join(" ; ");PP.adminRender();PP.showToast("Certains comptes n’ont pas été créés. Vérifiez la liste avant de réessayer.","error");}}else PP.adminClearCredentials();}
};
PP.bindAdminEvents = function(){
  document.getElementById("btn-admin-refresh-users")?.addEventListener("click",PP.adminLoad);
  document.getElementById("btn-admin-provision-all")?.addEventListener("click",PP.adminProvisionAll);
  document.getElementById("btn-admin-clear-credentials")?.addEventListener("click",PP.adminClearCredentials);
  document.querySelectorAll("#gm-nav-tabs .nav-tab").forEach(btn=>btn.addEventListener("click",()=>{if(btn.dataset.tab==="gm-tab-admin")PP.adminLoad();else PP.adminClearCredentials();}));
  document.querySelectorAll(".btn-logout").forEach(btn=>btn.addEventListener("click",()=>{PP.adminClearCredentials();PP.adminState.loaded=false;PP.adminState.key=null;PP.adminState.rows=[];PP.adminState.demoAccounts.clear();}));
};
