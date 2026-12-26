/* =========================================================
   POINT D'ENTRÉE UNIFIÉ : AUTH, ROUTAGE PAR RÔLE & TEMPS RÉEL (v4.1)
   ========================================================= */
window.PP = window.PP || {};
// A later user action (demo, login or logout) invalidates any pending auth route.
PP.authRouteVersion = 0;

PP.stopLiveSync = function () {
  PP.messageStop?.();
  if (PP.state.pollInterval) clearTimeout(PP.state.pollInterval);
  PP.state.pollInterval = null;
  clearTimeout(PP.realtimeRefreshTimer);
  PP.realtimeRefreshTimer = null;
  PP.realtimeHealthy = false;
  PP.realtimeLastEvent = 0;
  PP.refreshFlight = null;
  PP.syncGeneration = (PP.syncGeneration || 0) + 1;
  const channel = PP.state.realtimeChannel;
  PP.state.realtimeChannel = null;
  if (channel && PP.state.supabase) {
    Promise.resolve(PP.state.supabase.removeChannel(channel)).catch(console.warn);
  }
};

PP.iaAlertKey = function (o) {
  const content = String(o.content || "");
  if (o.category !== "ia_alert" && o.category !== "ai_alert" && !content.startsWith("Alerte IA")) return null;
  const normalized = content.replace(/(\d+)\.0(?=\s*(?:%|tCO₂))/g, "$1");
  return JSON.stringify([o.session_id || (PP.state.activeSession || {}).id || null, o.team_id || null, normalized]);
};

PP.dedupeIAObservations = function (observations) {
  const seen = new Set();
  return observations.filter((o) => {
    const key = PP.iaAlertKey(o);
    if (key === null) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

PP.openModal = function (modalId) {
  document.getElementById("modal-backdrop").classList.remove("hidden");
  document.querySelectorAll(".modal-box").forEach((m) => m.classList.add("hidden"));
  const target = document.getElementById(modalId);
  if (target) target.classList.remove("hidden");
};

PP.closeAllModals = function () {
  document.getElementById("modal-backdrop").classList.add("hidden");
  document.querySelectorAll(".modal-box").forEach((m) => m.classList.add("hidden"));
};

PP.updateTimerUI = function () {
  const mins = Math.floor(PP.state.timerSeconds / 60);
  const secs = PP.state.timerSeconds % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const gmDisp = document.getElementById("gm-timer-display");
  const teamDisp = document.getElementById("team-timer-display");
  if (gmDisp) gmDisp.textContent = formatted;
  if (teamDisp) teamDisp.textContent = formatted;
};

PP.timerTick = function () {
  if(!PP.state.timerRunning)return;
  const session=PP.state.activeSession;
  if(!session)return;
  const deadline=Date.parse(session.timer_ends_at);
  if(!Number.isFinite(deadline))return;
  PP.state.timerSeconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
  if(PP.state.timerSeconds===0)PP.state.timerRunning=false;
  PP.updateTimerUI();
  const button=document.getElementById("gm-timer-toggle");if(button)button.textContent=PP.state.timerRunning?"⏸":"▶";
  if(PP.state.timerSeconds===0&&!document.getElementById("team-view").classList.contains("hidden"))PP.renderTeam();
};
PP.startLocalTimerLoop = function () {
  if(PP.state.timerInterval)clearInterval(PP.state.timerInterval);
  PP.state.timerInterval=setInterval(PP.timerTick,1000);
};
PP.changeTimer = async function (change) {
  const session=PP.state.activeSession, route=PP.authRouteVersion, mode=PP.state.mode;
  if(!session || PP.timerSave || PP.state.profile?.role!=="gm")return;
  PP.timerTick();
  const prev={seconds:PP.state.timerSeconds,running:PP.state.timerRunning,ends:session.timer_ends_at,remaining:session.timer_remaining_seconds};
  let seconds=prev.seconds,running=prev.running;
  if(change==="toggle"){running=!running&&seconds>0;}
  if(change==="minus")seconds=Math.max(0,seconds-300);
  if(change==="plus")seconds=Math.min(86400,seconds+300);
  if(change==="reset")seconds=900;
  if(seconds===0)running=false;
  const ends=running?new Date(Date.now()+seconds*1000).toISOString():null;
  const save={sessionId:session.id,route}; PP.timerSave=save;
  const buttons=["gm-timer-toggle","gm-timer-minus","gm-timer-plus","gm-timer-reset"].map(x=>document.getElementById(x)).filter(Boolean);
  for(const b of buttons)b.disabled=true;
  const current=()=>PP.authRouteVersion===route&&PP.state.mode===mode&&PP.state.activeSession?.id===session.id;
  const display=(sec,run,end,remaining)=>{
    PP.state.timerSeconds=sec;PP.state.timerRunning=run;
    PP.state.activeSession.timer_ends_at=end;PP.state.activeSession.timer_remaining_seconds=remaining;
    PP.updateTimerUI();const b=document.getElementById("gm-timer-toggle");if(b)b.textContent=run?"⏸":"▶";
  };
  try {
    if(mode==="live"){
      const {data,error}=await PP.state.supabase.from("sessions").update({timer_ends_at:ends,timer_remaining_seconds:seconds}).eq("id",session.id).select("id").single();
      if(error||data?.id!==session.id)throw Error(error?.message||"Modification non confirmée.");
    }
    if(current()){display(seconds,running,ends,seconds);PP.timerTick();}
  }catch(error){
    if(current()){display(prev.seconds,prev.running,prev.ends,prev.remaining);PP.timerTick();PP.showToast("Chronomètre non enregistré : "+error.message,"error");}
  }finally{
    if(PP.timerSave===save)PP.timerSave=null;
    for(const b of buttons)b.disabled=false;
    if(current()&&mode==="live")try{await PP.refreshAllData();}catch{PP.showToast("Synchronisation du chronomètre indisponible.","error");}
  }
};

PP.clearSessionViews = function(){
  PP.notificationReset?.();
  PP.scenarioStudioClear?.();PP.scenarioProjectionClear?.();PP.genericEngineClear?.();
  PP.vigie?.reset();
  PP.messageReset?.();
  PP.adminClearCredentials?.();
  document.getElementById("team-view")?.classList.remove("candide-mode");
  document.getElementById("candide-session-wrapper")?.classList.add("hidden");
  for(const id of ["gm-teams-grid","gm-paradoxes-list","inbox-arbitrages","inbox-ia","inbox-notes","gm-audit-list","gm-admin-users-list","studio-sessions-list","team-activity-feed","team-paradoxes-list","team-arbitrages-history","team-roadmap-cards","team-switcher-select","gm-session-select","team-hero-name","team-hero-meta","team-budget-val","team-budget-init-txt","team-budget-pct-txt","team-budget-diff-txt","team-carbon-val","team-carbon-status-txt","team-cannib-val","team-cannib-status-txt","gm-kpi-budget","gm-kpi-carbon","gm-kpi-paradoxes","team-session-subtitle"]){const el=document.getElementById(id);if(el)el.textContent="";}
  Object.assign(PP.state,{user:null,profile:null,activeSession:null,sessions:[],teams:[],selectedTeamId:null,paradoxes:[],observations:[],accessRules:[],auditLogs:[],strictLock:false,timerRunning:false,timerSeconds:900});
};
PP.restrictCurrentAccess = function(){
  ++PP.authRouteVersion;PP.stopLiveSync();PP.adminClearCredentials?.();
  PP.clearSessionViews();PP.state.mode="login";
  document.getElementById("gm-view").classList.add("hidden");document.getElementById("team-view").classList.add("hidden");
  document.getElementById("login-screen").classList.remove("hidden");
  const err=document.getElementById("login-error");if(err){err.textContent="Accès indisponible ou équipe suspendue. Contactez le Maître du Jeu.";err.classList.remove("hidden");}
};

// Coalesce overlapping refreshes. An explicit refresh requested during a fetch
// schedules one trailing snapshot so a mutation is never lost.
PP.refreshAllData = function () {
  if (PP.state.mode !== "live") return Promise.resolve();
  const route = PP.authRouteVersion;
  const sessionId = PP.state.activeSession?.id || null;
  const prior = PP.refreshFlight;
  if (prior?.route === route && prior.sessionId === sessionId) {
    prior.again = true;
    return prior.promise;
  }
  const flight = {route, sessionId, again: false};
  PP.refreshFlight = flight;
  const current = () => PP.refreshFlight === flight && PP.state.mode === "live" && PP.authRouteVersion === route;
  flight.promise = (async () => {
    do {
      flight.again = false;
      await PP.refreshLiveSnapshot(current, flight);
    } while (flight.again && current());
  })().catch(error=>{if(current())PP.notificationReset?.();throw error;}).finally(() => { if (PP.refreshFlight === flight) PP.refreshFlight = null; });
  return flight.promise;
};

PP.refreshLiveSnapshot = async function (isCurrent, flight) {
  const sb = PP.state.supabase;

  // 1. Charger les sessions
  const { data: sessions, error: sessionsError } = await sb
    .from("sessions")
    .select("*")
    .order("created_at", { ascending: false });
  if (!isCurrent()) return;
  if (sessionsError) throw new Error("Impossible de synchroniser les promotions.");
  if (PP.state.profile?.role === "team" && (!sessions || !sessions.length)) {
    PP.restrictCurrentAccess(); return;
  }
  // Empty promotions are legitimate for an observer; check the authoritative active role
  // before showing an empty view so a suspended observer cannot keep an old snapshot.
  if (PP.state.profile?.role === "candide" && (!sessions || !sessions.length)) {
    const {data:role,error:roleError}=await sb.rpc("get_my_role");
    if(!isCurrent())return;
    if(roleError)throw new Error("Impossible de vérifier l’accès Candide.");
    if(role!=="candide"){PP.restrictCurrentAccess();return;}
  }

  const priorNotificationSessionId = PP.state.activeSession?.id || null;
  if (sessions && sessions.length > 0) {
    PP.state.sessions = sessions;
    if (!PP.state.activeSession || !sessions.some((s) => s.id === PP.state.activeSession.id)) {
      PP.state.activeSession = sessions.find((s) => s.status === "running") || sessions[0];
    } else {
      PP.state.activeSession = sessions.find((s) => s.id === PP.state.activeSession.id);
    }
  }

  const activeSess = PP.state.activeSession;
  if (priorNotificationSessionId !== (activeSess?.id || null)) PP.notificationReset?.();
  flight.sessionId = activeSess?.id || null;
  if (!activeSess || !sessions?.length) {
    PP.notificationReset?.();
    Object.assign(PP.state,{sessions:[],activeSession:null,teams:[],paradoxes:[],observations:[],auditLogs:[],accessRules:[],timerRunning:false,strictLock:false});
    if (!document.getElementById("gm-view").classList.contains("hidden")) PP.renderGM();
    if (!document.getElementById("team-view").classList.contains("hidden")) PP.renderTeam();
    return;
  }

  // Every snapshot comes from the current promotion, including a paused duration.
  if(!(PP.timerSave?.sessionId===activeSess.id && PP.timerSave?.route===PP.authRouteVersion)){
    const deadline=Date.parse(activeSess.timer_ends_at);
    if(Number.isFinite(deadline)){
      PP.state.timerSeconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
      PP.state.timerRunning=PP.state.timerSeconds>0&&activeSess.status==="running";
    }else{
      PP.state.timerSeconds=Number.isInteger(activeSess.timer_remaining_seconds)?activeSess.timer_remaining_seconds:900;
      PP.state.timerRunning=false;
    }
  }

  const toggleBtn = document.getElementById("gm-timer-toggle");
  if (toggleBtn) toggleBtn.textContent = PP.state.timerRunning ? "⏸" : "▶";
  PP.updateTimerUI();

  // 2. Charger équipes, paradoxes, observations, audit et règles d'accès en parallèle
  const isGM = PP.state.profile?.role === "gm";
  const [teamsRes, paradoxesRes, obsRes, auditRes, accessRes] = await Promise.all([
    sb.from("teams").select("*").eq("session_id", activeSess.id).order("name", { ascending: true }),
    sb.from("paradoxes").select("*").eq("session_id", activeSess.id).order("sequence_order", { ascending: true }),
    sb.from("observations").select("*").eq("session_id", activeSess.id).order("created_at", { ascending: false }),
    isGM ? sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(40) : {data: []},
    isGM ? sb.from("user_access_rules").select("*").order("email", { ascending: true }) : {data: []}
  ]);
  if (!isCurrent() || PP.state.activeSession?.id !== activeSess.id) return;
  if ([teamsRes,paradoxesRes,obsRes,auditRes,accessRes].some(result => result.error)) throw new Error("Synchronisation incomplète. Nouvelle tentative automatique.");

  if(PP.state.profile?.role==="team" && (!teamsRes.data || !teamsRes.data.some(t=>t.id===PP.state.profile.team_id))){PP.restrictCurrentAccess();return;}
  if (teamsRes.data) PP.state.teams = teamsRes.data;
  if (paradoxesRes.data) PP.state.paradoxes = paradoxesRes.data;
  if (obsRes.data) {
    PP.state.observations = obsRes.data;
    PP.state.strictLock = false;
    const sysCfg = obsRes.data.find((o) => String(o.content || "").startsWith("[SYS_CONFIG]"));
    if (sysCfg) {
      try {
        const jsonPart = JSON.parse(sysCfg.content.replace("[SYS_CONFIG]", "").trim());
        PP.state.strictLock = Boolean(jsonPart.strict_lock);
      } catch (e) {}
    }
  }
  if (auditRes.data) PP.state.auditLogs = auditRes.data;
  if (accessRes && accessRes.data) PP.state.accessRules = accessRes.data;

  if (!document.getElementById("gm-view").classList.contains("hidden")) {
    PP.renderGM();
  }
  if (!document.getElementById("team-view").classList.contains("hidden")) {
    PP.renderTeam();
  }
  PP.notificationObserveSnapshot?.();
};

PP.startRealtimeAndPolling = function () {
  PP.stopLiveSync();
  const generation = PP.syncGeneration, authRoute = PP.authRouteVersion;
  const current = () => PP.state.mode === "live" && generation === PP.syncGeneration && authRoute === PP.authRouteVersion;
  const refresh = () => PP.refreshAllData().catch(() => console.warn("Synchronisation temporairement indisponible"));
  let genericDirty = false;
  // A connected socket alone does not prove that database changes arrive.
  // Use 12s polling only after a recent event; otherwise retain 4s fallback.
  const schedulePoll = () => {
    if (!current()) return;
    clearTimeout(PP.state.pollInterval);
    const recentEvent = PP.realtimeLastEvent > 0 && Date.now()-PP.realtimeLastEvent < 60000;
    const base = PP.realtimeHealthy && recentEvent ? 12000 : PP.CONFIG.POLL_INTERVAL_MS;
    PP.state.pollInterval = setTimeout(async () => {
      if (!current()) return;
      if (!PP.refreshFlight) await refresh();
      schedulePoll();
    }, Math.round(base * (0.9 + Math.random() * 0.2)));
  };
  const onChange = () => {
    if (!current()) return;
    PP.realtimeLastEvent = Date.now();
    if (PP.realtimeRefreshTimer) return;
    PP.realtimeRefreshTimer = setTimeout(async () => {
      PP.realtimeRefreshTimer = null;
      if (!current()) return;
      const refreshGeneric = genericDirty; genericDirty = false;
      await refresh();
      // Do not trust/persist Realtime row payloads. Force a new RLS snapshot after
      // the normal route-checked refresh (otherwise the 2.5s generic throttle can skip it).
      if (refreshGeneric && current() && PP.state.profile?.active === true && PP.state.activeSession?.id) {
        const role=PP.state.profile.role, view=role==='gm'?'gm':(['team','candide'].includes(role)?'team':null);
        if(view) try{await PP.genericEngineRefresh?.(view,true)}catch{/* periodic poll/reconnect handles failure */}
      }
    }, 150);
  };
  const onGenericChange = () => {if(current()){genericDirty=true;onChange();}};

  if (current() && PP.state.supabase) {
    const channel = PP.state.supabase.channel("pp-live-sync");
    if (PP.state.profile?.role === "team") {
      // Ignore DELETE payloads on shared publications; reconcile removals via polling.
      const sid = PP.state.activeSession?.id, tid = PP.state.profile.team_id;
      const subscriptions = [["sessions", "id", sid], ["teams", "id", tid], ["paradoxes", "team_id", tid], ["observations", "session_id", sid]];
      for (const [table, column, value] of subscriptions) {
        if (!value) continue;
        for (const event of ["INSERT", "UPDATE"]) channel.on("postgres_changes", {event, schema: "public", table, filter: column+"=eq."+value}, onChange);
      }
    } else if (PP.state.profile?.role === "candide") {
      for (const table of ["sessions","teams","paradoxes","observations"]) for(const event of ["INSERT","UPDATE"]) channel.on("postgres_changes",{event,schema:"public",table},onChange);
    } else {
      for (const table of ["sessions","teams","paradoxes","observations"]) channel.on("postgres_changes", {event:"*",schema:"public",table},onChange);
    }
    if (PP.CONFIG?.GENERIC_REALTIME === true) {
      // Feature gate: registering a missing table can break the shared channel on an unmigrated DB.
      // Staff may switch promotions; their RLS already limits what they can receive. Team routes
      // receive only their bound session/values. Ignore DELETE events entirely.
      const role=PP.state.profile?.role, sid=PP.state.activeSession?.id, tid=PP.state.profile?.team_id;
      if(role==='team'&&sid&&tid) {
        for(const [table,column,value] of [['pp_generic_runtime','session_id',sid],['pp_generic_released_events','session_id',sid],['pp_generic_values','team_id',tid]])
          for(const event of ['INSERT','UPDATE']) channel.on('postgres_changes',{event,schema:'public',table,filter:column+'=eq.'+value},onGenericChange);
      } else if (['gm','candide'].includes(role)) {
        for(const table of ['pp_generic_runtime','pp_generic_values','pp_generic_released_events'])
          for(const event of ['INSERT','UPDATE']) channel.on('postgres_changes',{event,schema:'public',table},onGenericChange);
      }
    }
    // Access suspension is enforced by RLS immediately; periodic polling clears the UI.
    PP.state.realtimeChannel = channel.subscribe(status => {
        if (!current()) return;
        PP.realtimeHealthy = status === "SUBSCRIBED";
        if (!PP.realtimeHealthy) PP.realtimeLastEvent = 0;
        schedulePoll();
      });
  }
  schedulePoll();
};

PP.routeUserToRoleView = async function (user, routeVersion = ++PP.authRouteVersion) {
  const sb = PP.state.supabase;
  const isCurrent = () => PP.authRouteVersion === routeVersion;
  if (!isCurrent()) return;

  const { data: profile, error } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (!isCurrent()) return;

  if (error) {
    throw new Error(error.message);
  }

  // The profile is authoritative; legacy access rules can suspend but cannot elevate a role.
  const effectiveRole=profile.role;
  const effectiveTeamId=profile.team_id||null;
  if(profile.active===false || !["gm","team","candide"].includes(effectiveRole) || (effectiveRole==="team"&&!effectiveTeamId)){
    throw new Error("Accès suspendu ou équipe non affectée. Contactez le Maître du Jeu.");
  }
  const email=String(user.email||"").toLowerCase();
  if(email){
    const {data:rule,error:ruleError}=await sb.from("user_access_rules").select("active").eq("email",email).maybeSingle();
    if(!isCurrent())return;
    if(ruleError||rule?.active===false)throw new Error("Accès non disponible. Contactez le Maître du Jeu.");
  }
  PP.clearSessionViews();
  PP.state.sessions=[];PP.state.activeSession=null;PP.state.teams=[];PP.state.paradoxes=[];PP.state.observations=[];PP.state.selectedTeamId=effectiveTeamId;
  if (!isCurrent()) return;
  PP.state.user = user;
  PP.state.mode = "live";
  PP.state.profile = { ...profile, role: effectiveRole, team_id: effectiveTeamId };
  try { await PP.refreshAllData(); } catch (error) {
    if (isCurrent()) { PP.stopLiveSync(); PP.clearSessionViews(); PP.state.mode="login"; }
    throw error;
  }
  if (!isCurrent()) return;
  PP.startRealtimeAndPolling();

  document.getElementById("login-screen").classList.add("hidden");

  if (effectiveRole === "gm") {
    document.getElementById("team-view").classList.add("hidden");
    document.getElementById("gm-view").classList.remove("hidden");
    document.getElementById("gm-conn-badge").innerHTML = `<span class="dot"></span> Supabase Live`;
    PP.renderGM();
  } else {
    document.getElementById("gm-view").classList.add("hidden");
    document.getElementById("team-view").classList.remove("hidden");
    document.getElementById("btn-back-to-gm").classList.add("hidden");
    document.getElementById("team-conn-badge").innerHTML = effectiveRole==="candide" ? `<span class="dot"></span> Candide · Consultation` : `<span class="dot"></span> Supabase Live`;

    PP.state.selectedTeamId=effectiveTeamId;
    PP.renderTeam();
  }
  PP.notificationObserveSnapshot?.();
};

PP.enterDemoMode = function (role) {
  PP.notificationReset?.();
  PP.scenarioStudioClear?.();PP.scenarioProjectionClear?.();PP.genericEngineClear?.();
  PP.vigie?.reset();
  PP.messageReset?.();
  ++PP.authRouteVersion;
  PP.adminClearCredentials?.();
  PP.demoSessionStore?.clear();
  PP.stopLiveSync();
  PP.state.user = null;
  PP.state.mode = role === "gm" ? "demo-gm" : role==="candide" ? "demo-candide" : "demo-team";
  PP.state.profile = { role, display_name: role === "gm" ? "Maître du Jeu (Démo)" : role==="candide" ? "Candide (Démo)" : "Équipe Alpha (Démo)" };
  PP.state.accessRules = [
    { email: "equipe.alpha@paradox.local", role: "team", team_id: null, active: true }
  ];
  PP.loadDemoData();
  if(role==="candide"){
    const other={id:"candide-demo-session-2",name:"Promotion de démonstration — deuxième groupe",status:"draft",current_phase:1,timer_ends_at:null};
    PP.state.sessions.push(other);
    PP.demoSessionStore.set(other.id,{teams:[
      {id:"candide-demo-gamma",session_id:other.id,name:"Équipe Gamma",budget_initial:100000,budget_current:84000,carbon_score:35,cannibalization_rate:7},
      {id:"candide-demo-delta",session_id:other.id,name:"Équipe Delta",budget_initial:100000,budget_current:95000,carbon_score:26,cannibalization_rate:3}
    ],paradoxes:[],observations:[],timerSeconds:900,timerRunning:false});
    PP.state.auditLogs=[];PP.state.accessRules=[];
  }
  PP.updateTimerUI();

  document.getElementById("login-screen").classList.add("hidden");
  if (role === "gm") {
    document.getElementById("team-view").classList.add("hidden");
    document.getElementById("gm-view").classList.remove("hidden");
    document.getElementById("gm-conn-badge").innerHTML = `<span class="dot"></span> Mode Démo isolé`;
    PP.renderGM();
  } else {
    document.getElementById("gm-view").classList.add("hidden");
    document.getElementById("team-view").classList.remove("hidden");
    document.getElementById("btn-back-to-gm").classList.add("hidden");
    document.getElementById("team-conn-badge").innerHTML = role==="candide" ? `<span class="dot"></span> Candide · Démo` : `<span class="dot"></span> Mode Démo isolé`;
    PP.renderTeam();
  }
};

document.addEventListener("DOMContentLoaded", async () => {
  const sb = PP.initSupabase();
  PP.startLocalTimerLoop();

  PP.bindStudioEvents();
  PP.bindGMEvents();
  PP.bindTeamEvents();
  PP.bindAdminEvents?.();
  PP.bindUserEvents?.();
  PP.bindMessageEvents?.();

  const pwdInput = document.getElementById("login-password");
  document.getElementById("toggle-password-btn").addEventListener("click", () => {
    const isHidden = pwdInput.type === "password";
    pwdInput.type = isHidden ? "text" : "password";
    document.getElementById("eye-icon-open").classList.toggle("hidden", isHidden);
    document.getElementById("eye-icon-closed").classList.toggle("hidden", !isHidden);
  });

  document.querySelectorAll(".btn-theme-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const isDark = document.body.classList.toggle("dark-mode");
      document.querySelectorAll(".btn-theme-toggle").forEach((b) => (b.textContent = isDark ? "☀️" : "🌙"));
    });
  });

  document.querySelectorAll(".modal-close-btn").forEach((btn) => {
    btn.addEventListener("click", PP.closeAllModals);
  });
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") PP.closeAllModals();
  });

  document.getElementById("btn-demo-gm").addEventListener("click", () => PP.enterDemoMode("gm"));
  document.getElementById("btn-demo-team").addEventListener("click", () => PP.enterDemoMode("team"));
  document.getElementById("btn-demo-candide")?.addEventListener("click", () => PP.enterDemoMode("candide"));

  document.querySelectorAll(".btn-logout").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const routeVersion = ++PP.authRouteVersion;
      const wasLive = PP.state.mode === "live";
      PP.state.mode = "login";
      PP.notificationReset?.();
      PP.scenarioStudioClear?.();PP.scenarioProjectionClear?.();PP.genericEngineClear?.();
      PP.stopLiveSync();
      if (wasLive && sb) {
        await sb.auth.signOut();
      }
      if (PP.authRouteVersion !== routeVersion) return;
      PP.clearSessionViews();
      document.getElementById("gm-view").classList.add("hidden");
      document.getElementById("team-view").classList.add("hidden");
      document.getElementById("login-screen").classList.remove("hidden");
      PP.showToast("Vous êtes déconnecté", "info");
    });
  });

  const loginForm = document.getElementById("login-form");
  const loginErr = document.getElementById("login-error");
  const loginBtn = document.getElementById("login-submit-btn");

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginErr.classList.add("hidden");
    loginBtn.disabled = true;
    const routeVersion = ++PP.authRouteVersion;
    PP.notificationReset?.();
    PP.scenarioStudioClear?.();PP.scenarioProjectionClear?.();PP.genericEngineClear?.();

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await PP.routeUserToRoleView(data.user, routeVersion);
    } catch (err) {
      if (PP.authRouteVersion !== routeVersion) return;
      loginErr.textContent = err.message || "Identifiants incorrects.";
      loginErr.classList.remove("hidden");
    } finally {
      loginBtn.disabled = false;
    }
  });

  if (sb) {
    const routeVersion = PP.authRouteVersion;
    const { data } = await sb.auth.getSession();
    if (PP.authRouteVersion === routeVersion && data && data.session && data.session.user) {
      try {
        await PP.routeUserToRoleView(data.session.user, routeVersion);
      } catch (e) {}
    }
  }
});
