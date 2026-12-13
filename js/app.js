/* =========================================================
   POINT D'ENTRÉE UNIFIÉ : AUTH, ROUTAGE PAR RÔLE & TEMPS RÉEL (v4.1)
   ========================================================= */
window.PP = window.PP || {};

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

PP.startLocalTimerLoop = function () {
  if (PP.state.timerInterval) clearInterval(PP.state.timerInterval);
  PP.state.timerInterval = setInterval(() => {
    if (PP.state.timerRunning && PP.state.timerSeconds > 0) {
      PP.state.timerSeconds -= 1;
      PP.updateTimerUI();
      if (PP.state.timerSeconds === 0 && !document.getElementById("team-view").classList.contains("hidden")) {
        PP.renderTeam();
      }
    }
  }, 1000);
};

PP.syncTimerToBackend = async function () {
  if (PP.state.mode !== "live" || !PP.state.activeSession) return;
  const endsAt = PP.state.timerRunning
    ? new Date(Date.now() + PP.state.timerSeconds * 1000).toISOString()
    : null;
  await PP.state.supabase
    .from("sessions")
    .update({ timer_ends_at: endsAt })
    .eq("id", PP.state.activeSession.id);
};

PP.refreshAllData = async function () {
  if (PP.state.mode !== "live") return;
  const sb = PP.state.supabase;

  // 1. Charger les sessions
  const { data: sessions } = await sb
    .from("sessions")
    .select("*")
    .order("created_at", { ascending: false });

  if (sessions && sessions.length > 0) {
    PP.state.sessions = sessions;
    if (!PP.state.activeSession || !sessions.some((s) => s.id === PP.state.activeSession.id)) {
      PP.state.activeSession = sessions.find((s) => s.status === "running") || sessions[0];
    } else {
      PP.state.activeSession = sessions.find((s) => s.id === PP.state.activeSession.id);
    }
  }

  const activeSess = PP.state.activeSession;
  if (!activeSess) return;

  // Synchronisation chrono depuis timer_ends_at
  if (activeSess.timer_ends_at) {
    const diffSec = Math.max(0, Math.round((new Date(activeSess.timer_ends_at).getTime() - Date.now()) / 1000));
    PP.state.timerSeconds = diffSec;
    PP.state.timerRunning = diffSec > 0 && activeSess.status === "running";
  } else {
    PP.state.timerRunning = false;
  }
  const toggleBtn = document.getElementById("gm-timer-toggle");
  if (toggleBtn) toggleBtn.textContent = PP.state.timerRunning ? "⏸" : "▶";
  PP.updateTimerUI();

  // 2. Charger équipes, paradoxes, observations, audit et règles d'accès en parallèle
  const [teamsRes, paradoxesRes, obsRes, auditRes, accessRes] = await Promise.all([
    sb.from("teams").select("*").eq("session_id", activeSess.id).order("name", { ascending: true }),
    sb.from("paradoxes").select("*").eq("session_id", activeSess.id).order("created_at", { ascending: false }),
    sb.from("observations").select("*").eq("session_id", activeSess.id).order("created_at", { ascending: false }),
    sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(40),
    sb.from("user_access_rules").select("*").order("email", { ascending: true })
  ]);

  if (teamsRes.data) PP.state.teams = teamsRes.data;
  if (paradoxesRes.data) PP.state.paradoxes = paradoxesRes.data;
  if (obsRes.data) {
    PP.state.observations = obsRes.data;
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
};

PP.startRealtimeAndPolling = function () {
  if (PP.state.pollInterval) clearInterval(PP.state.pollInterval);
  PP.state.pollInterval = setInterval(() => {
    if (PP.state.mode === "live") PP.refreshAllData();
  }, PP.CONFIG.POLL_INTERVAL_MS);

  if (PP.state.mode === "live" && PP.state.supabase && !PP.state.realtimeChannel) {
    PP.state.realtimeChannel = PP.state.supabase
      .channel("pp-live-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "sessions" }, () => PP.refreshAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "teams" }, () => PP.refreshAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "paradoxes" }, () => PP.refreshAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "observations" }, () => PP.refreshAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "user_access_rules" }, () => PP.refreshAllData())
      .subscribe();
  }
};

PP.routeUserToRoleView = async function (user) {
  const sb = PP.state.supabase;
  PP.state.user = user;
  PP.state.mode = "live";

  const { data: profile, error } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  // Vérifier si une règle d'accès personnalisée existe pour cet e-mail
  const email = String(user.email || "").toLowerCase();
  let effectiveRole = profile.role;
  let effectiveTeamId = profile.team_id || null;

  if (email) {
    const { data: rule } = await sb
      .from("user_access_rules")
      .select("*")
      .eq("email", email)
      .maybeSingle();

    if (rule) {
      if (rule.active === false) {
        await sb.auth.signOut();
        throw new Error("Votre accès a été suspendu par le Maître du Jeu.");
      }
      effectiveRole = rule.role || effectiveRole;
      effectiveTeamId = rule.team_id || effectiveTeamId;
    }
  }

  PP.state.profile = { ...profile, role: effectiveRole, team_id: effectiveTeamId };
  await PP.refreshAllData();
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
    document.getElementById("team-conn-badge").innerHTML = `<span class="dot"></span> Supabase Live`;

    if (effectiveTeamId) {
      PP.state.selectedTeamId = effectiveTeamId;
    } else if (profile.display_name) {
      const match = PP.state.teams.find((t) =>
        t.name.toLowerCase().includes(profile.display_name.toLowerCase())
      );
      if (match) PP.state.selectedTeamId = match.id;
    }
    PP.renderTeam();
  }
};

PP.enterDemoMode = function (role) {
  PP.state.mode = role === "gm" ? "demo-gm" : "demo-team";
  PP.state.profile = { role, display_name: role === "gm" ? "Maître du Jeu (Démo)" : "Équipe Alpha (Démo)" };
  PP.state.accessRules = [
    { email: "equipe.alpha@paradox.local", role: "team", team_id: null, active: true }
  ];
  PP.loadDemoData();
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
    document.getElementById("team-conn-badge").innerHTML = `<span class="dot"></span> Mode Démo isolé`;
    PP.renderTeam();
  }
};

document.addEventListener("DOMContentLoaded", async () => {
  const sb = PP.initSupabase();
  PP.startLocalTimerLoop();

  PP.bindStudioEvents();
  PP.bindGMEvents();
  PP.bindTeamEvents();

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

  document.querySelectorAll(".btn-logout").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (PP.state.pollInterval) clearInterval(PP.state.pollInterval);
      if (PP.state.mode === "live" && sb) {
        await sb.auth.signOut();
      }
      PP.state.user = null;
      PP.state.profile = null;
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

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await PP.routeUserToRoleView(data.user);
    } catch (err) {
      loginErr.textContent = err.message || "Identifiants incorrects.";
      loginErr.classList.remove("hidden");
    } finally {
      loginBtn.disabled = false;
    }
  });

  if (sb) {
    const { data } = await sb.auth.getSession();
    if (data && data.session && data.session.user) {
      try {
        await PP.routeUserToRoleView(data.session.user);
      } catch (e) {}
    }
  }
});
