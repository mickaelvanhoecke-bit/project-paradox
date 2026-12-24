/* Administration nominative et espace Candide. No passwords in logs or storage. */
window.PP=window.PP||{};
PP.isCandide=()=>PP.state.mode==="demo-candide"||(PP.state.mode==="live"&&PP.state.profile?.role==="candide");
PP.usersState={route:null,epoch:0,busy:false,loaded:false,rows:[],demo:new Map(),error:""};
PP.usersRoute=()=>[PP.authRouteVersion,PP.state.mode,PP.state.user?.id||"demo"].join(":");
PP.usersVisible=()=>PP.adminIsGM()&&!document.getElementById("gm-view")?.classList.contains("hidden")&&!document.getElementById("gm-tab-admin")?.classList.contains("hidden");
PP.userClearCredentials=()=>{
  PP.usersState.epoch++;
  document.getElementById("candide-credentials-list")?.replaceChildren();
  document.getElementById("candide-credentials")?.classList.add("hidden");
  for(const id of ["gm-current-password","gm-new-password","gm-confirm-password"]){const el=document.getElementById(id);if(el)el.value="";}
  const detail=document.getElementById("gm-password-details");if(detail)detail.open=false;
};
PP.usersResetRoute=()=>{
  const m=PP.usersState,key=PP.usersRoute();
  if(m.route===key)return;
  PP.userClearCredentials();
  const nameInput=document.getElementById("gm-own-name-input");if(nameInput){nameInput.value="";delete nameInput.dataset.editing;}
  const status=document.getElementById("gm-account-result");if(status)status.textContent="";
  Object.assign(m,{route:key,busy:false,loaded:false,rows:[],demo:new Map(),error:""});
};
PP.usersInvoke=async(payload)=>{
  if(!PP.adminIsGM()||PP.state.mode!=="live")throw Error("Réservé au Maître du Jeu.");
  const {data,error}=await PP.state.supabase.functions.invoke("admin-users",{body:payload});
  if(error)throw Error("L'administration des utilisateurs n'a pas répondu. Actualisez avant de réessayer.");
  if(data?.error)throw Error(data.error);
  return data;
};
PP.usersShowPassword=(data)=>{
  const panel=document.getElementById("candide-credentials"),list=document.getElementById("candide-credentials-list");if(!panel||!list)return;
  list.replaceChildren(PP.adminElement("strong",data.display_name),PP.adminElement("p",data.email),PP.adminElement("code",data.password));
  panel.classList.remove("hidden");
};
PP.usersRender=()=>{
  const m=PP.usersState,list=document.getElementById("candide-users-list"),status=document.getElementById("candide-status"),create=document.getElementById("btn-create-candide");
  if(!list||!status||!create)return;
  if(!PP.usersVisible())return;
  const demo=PP.state.mode==="demo-gm";
  document.getElementById("gm-own-email").textContent=demo?"gm@demo.invalid":String(PP.state.user?.email||"Compte GM");
  const name=PP.state.profile?.display_name||"Maître du Jeu";
  document.getElementById("gm-own-name").textContent=name;
  const inp=document.getElementById("gm-own-name-input");
  if(document.activeElement!==inp&&!inp.dataset.editing)inp.value=name;
  status.textContent=m.busy?"Traitement en cours…":m.error||(!m.loaded?"Actualisez la liste.":demo?"Démo : comptes Candide fictifs.":m.rows.length+" compte(s) Candide.");
  create.disabled=m.busy||!m.loaded||!!m.error;
  document.getElementById("btn-refresh-candides").disabled=m.busy;
  list.replaceChildren();
  if(m.loaded&&!m.rows.length)list.append(PP.adminElement("p","Aucun utilisateur Candide créé.","muted-text"));
  for(const row of m.rows){
    const card=PP.adminElement("div","","item-card");
    card.append(PP.adminElement("h4",row.display_name),PP.adminElement("p",row.email||"Adresse à vérifier","muted-text"),PP.adminElement("p",row.status==="incomplete"?"Compte incomplet · à vérifier":row.active?"● Actif · lecture seule":"● Suspendu","muted-text"));
    if(row.status!=="incomplete") {
      const action=PP.adminElement("div","","item-actions-row");
      action.append(PP.adminButton(row.active?"Suspendre":"Réactiver",()=>{if(confirm((row.active?"Suspendre":"Réactiver")+" ce compte Candide ?"))PP.usersMutate("set_candide_access",{user_id:row.user_id,active:!row.active});},m.busy),
       PP.adminButton("Nouveau mot de passe",()=>{if(confirm("Réinitialiser le mot de passe de ce Candide ? L’ancien mot de passe ne fonctionnera plus pour une nouvelle connexion."))PP.usersMutate("reset_candide_password",{user_id:row.user_id});},m.busy));
      card.append(action);
    }list.append(card);
  }
};
PP.usersLoad=async()=>{
  if(!PP.usersVisible())return;
  PP.usersResetRoute();const m=PP.usersState;if(m.busy)return;
  const route=m.route;m.busy=true;m.error="";PP.usersRender();
  try{
    const rows=PP.state.mode==="demo-gm"?[...m.demo.values()]:(await PP.usersInvoke({action:"list_candides"})).users;
    if(route!==PP.usersRoute())return;
    m.rows=rows||[];m.loaded=true;
  }catch(error){if(route===PP.usersRoute()){m.error=error.message;m.loaded=false;}}
  finally{if(route===PP.usersRoute()){m.busy=false;PP.usersRender();}}
};
PP.usersMutate=async(action,input)=>{
  if(!PP.usersVisible()||!PP.adminIsGM())return;
  PP.usersResetRoute();const m=PP.usersState;if(m.busy||!m.loaded)return;
  const route=m.route,epoch=m.epoch;m.busy=true;m.error="";PP.usersRender();
  let result;
  try {
    if(PP.state.mode==="demo-gm"){
      if(action==="create_candide"){
        if([...m.demo.values()].some(u=>u.email===input.email))throw Error("Adresse déjà utilisée.");
        const id="demo-candide-"+crypto.randomUUID();
        const user={user_id:id,display_name:input.display_name,email:input.email,active:true,status:"ready"};m.demo.set(id,user);
        result={...user,password:PP.adminSyntheticPassword()};
      }else{
        const u=m.demo.get(input.user_id);if(!u)throw Error("Compte introuvable.");
        if(action==="set_candide_access")u.active=input.active;
        if(action==="reset_candide_password")result={...u,password:PP.adminSyntheticPassword()};
      }
    }else result=await PP.usersInvoke({action,...input});
    if(route!==PP.usersRoute())return;
    if(result?.password&&epoch===m.epoch&&PP.usersVisible())PP.usersShowPassword(result);
    if(action==="create_candide")document.getElementById("candide-create-form")?.reset();
    PP.showToast(action==="create_candide"?"Compte Candide créé.":"Compte Candide mis à jour.","success");
  }catch(error){if(route===PP.usersRoute()){m.error=error.message;PP.showToast(m.error,"error");}}
  finally{if(route===PP.usersRoute()){m.busy=false;const err=m.error;await PP.usersLoad();if(err&&route===PP.usersRoute()){m.error=err;PP.usersRender();}}}
};
PP.gmOwnName=async e=>{
  e.preventDefault();if(!PP.usersVisible())return;
  const name=document.getElementById("gm-own-name-input").value.trim();
  if(!name||name.length>100)return;
  const route=PP.usersRoute(),button=e.target.querySelector("button");
  button.disabled=true;
  const status=document.getElementById("gm-account-result");
  try{
    if(PP.state.mode==="live"){const {error}=await PP.state.supabase.rpc("pp_update_own_gm_name",{p_name:name});if(error)throw Error("Impossible de modifier le nom.");}
    if(route!==PP.usersRoute())return;
    PP.state.profile.display_name=name;document.getElementById("gm-own-name-input").dataset.editing="";
    status.textContent="Nom enregistré.";PP.usersRender();
  }catch(error){if(route===PP.usersRoute())status.textContent=error.message;}
  finally{button.disabled=false;}
};
PP.gmOwnPassword=async e=>{
  e.preventDefault();if(!PP.usersVisible())return;
  const route=PP.usersRoute(),status=document.getElementById("gm-account-result"),button=e.target.querySelector("button");
  const old=document.getElementById("gm-current-password").value,next=document.getElementById("gm-new-password").value,again=document.getElementById("gm-confirm-password").value;
  if(!old||next!==again||next.length<12||new TextEncoder().encode(next).length>72||old===next){status.textContent="Choisissez un nouveau mot de passe différent, de 12 caractères minimum, et confirmez-le.";return;}
  button.disabled=true;
  try{
    if(PP.state.mode==="live"){
      const currentId=PP.state.user.id,email=PP.state.user.email;
      // Use a non-persisted client: a delayed reauthentication must never take over
      // the main app session after logout or a switch to the demo.
      const reauth=window.supabase.createClient(PP.CONFIG.SUPABASE_URL,PP.CONFIG.SUPABASE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      try {
        const {data,error}=await reauth.auth.signInWithPassword({email,password:old});
        if(error||data?.user?.id!==currentId)throw Error("Mot de passe actuel incorrect, ou nouvelle authentification impossible.");
        if(route!==PP.usersRoute())return;
        const {data:updated,error:changeError}=await reauth.auth.updateUser({password:next});
        if(changeError||updated?.user?.id!==currentId)throw Error("Le service n’a pas confirmé le changement du mot de passe.");
      } finally { try { await reauth.auth.signOut({scope:"local"}); } catch {} }
    }
    if(route!==PP.usersRoute())return;
    status.textContent=PP.state.mode==="demo-gm"?"Démo : aucun mot de passe réel modifié.":"Mot de passe modifié pour votre compte.";
  }catch(error){if(route===PP.usersRoute())status.textContent=error.message;}
  finally{for(const id of ["gm-current-password","gm-new-password","gm-confirm-password"])document.getElementById(id).value="";button.disabled=false;}
};
PP.bindUserEvents=function(){
  document.getElementById("candide-create-form")?.addEventListener("submit",e=>{e.preventDefault();const display_name=document.getElementById("candide-name").value.trim(),email=document.getElementById("candide-email").value.trim().toLowerCase();if(display_name&&email)PP.usersMutate("create_candide",{display_name,email});});
  document.getElementById("btn-refresh-candides")?.addEventListener("click",PP.usersLoad);
  document.getElementById("btn-clear-candide-credentials")?.addEventListener("click",PP.userClearCredentials);
  document.getElementById("gm-own-name-form")?.addEventListener("submit",PP.gmOwnName);
  document.getElementById("gm-own-name-input")?.addEventListener("input",e=>{e.target.dataset.editing="true";});
  document.getElementById("gm-own-password-form")?.addEventListener("submit",PP.gmOwnPassword);
  document.querySelectorAll("#gm-nav-tabs .nav-tab").forEach(btn=>btn.addEventListener("click",()=>{if(btn.dataset.tab==="gm-tab-admin")PP.usersLoad();else PP.userClearCredentials();}));
  document.getElementById("candide-session-select")?.addEventListener("change",async e=>{if(!PP.isCandide())return;try{await PP.switchActiveSession(e.target.value);}catch{PP.showToast("Promotion indisponible. Réessayez.","error");}});
};
