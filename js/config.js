/* =========================================================
   CONFIGURATION SUPABASE, ÉTAT GLOBAL & UTILITAIRES PARTAGÉS
   ========================================================= */
window.PP = window.PP || {};

PP.CONFIG = {
  SUPABASE_URL: "https://ssysfpwhojzklzpbdxfl.supabase.co",
  SUPABASE_KEY: "sb_publishable_oMRfyK7yRvkUfHeKOQgX1w_1Hx5tIi4",
  // Enable only after migration is deployed and verified in the target environment.
  PERSISTENT_NOTIFICATIONS: false,
  GENERIC_REALTIME: false, // enable only after generic-notifications.sql and validation
  POLL_INTERVAL_MS: 4000
};

PP.state = {
  mode: "live", // "live" | "demo-gm" | "demo-team"
  supabase: null,
  user: null,
  profile: null,
  sessions: [],
  activeSession: null,
  teams: [],
  selectedTeamId: null,
  paradoxes: [],
  observations: [],
  auditLogs: [],
  strictLock: false,
  timerSeconds: 900,
  timerRunning: false,
  timerInterval: null,
  pollInterval: null,
  realtimeChannel: null,
  dismissedIaIds: JSON.parse(localStorage.getItem("pp_dismissed_ia") || "[]"),
  roadmapDone: JSON.parse(localStorage.getItem("pp_roadmap_done") || "{}"),
  teamFormDraft: {
    paradoxId: "",
    posture: "Équilibre Rentabilité / RSE",
    title: "",
    justification: ""
  }
};

PP.initSupabase = function () {
  if (!PP.state.supabase && window.supabase) {
    PP.state.supabase = window.supabase.createClient(
      PP.CONFIG.SUPABASE_URL,
      PP.CONFIG.SUPABASE_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true
        }
      }
    );
  }
  return PP.state.supabase;
};

PP.escapeHtml = function (str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

PP.formatMoney = function (val) {
  const num = Number(val || 0);
  return num.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " €";
};

PP.formatTime = function (isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    return "";
  }
};

/**
 * Calcul unifié de la santé d'une équipe (corrige l'affichage Trajectoire OK vs Vigilance)
 */
PP.getTeamHealth = function (team) {
  const budget = Number(team.budget_current ?? 100000);
  const carbon = Number(team.carbon_score ?? 0);
  const cannib = Number(team.cannibalization_rate ?? 0);

  const alerts = [];
  if (budget < 60000) alerts.push({ type: "danger", label: "Alerte Budget" });
  if (carbon > 40) alerts.push({ type: carbon > 75 ? "danger" : "warn", label: "Vigilance Carbone" });
  if (cannib > 10) alerts.push({ type: cannib > 20 ? "danger" : "warn", label: "Risque Marché" });

  if (alerts.length === 0) {
    return { level: "ok", label: "✓ Trajectoire OK" };
  }
  if (alerts.length > 1) {
    const hasDanger = alerts.some((a) => a.type === "danger");
    return {
      level: hasDanger ? "danger" : "warn",
      label: "⚠ Vigilance Multi-Critères"
    };
  }
  return {
    level: alerts[0].type,
    label: "⚠ " + alerts[0].label
  };
};

PP.showToast = function (message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast-item ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.3s ease";
    setTimeout(() => el.remove(), 320);
  }, 4200);
};

/* Jeu de données isolé pour le mode Démonstration hors-ligne */
PP.loadDemoData = function () {
  const demoSession = {
    id: "demo-session-1",
    name: "Session Démo — Master Management de Projet",
    status: "running",
    current_phase: 1,
    timer_ends_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
  };
  PP.state.sessions = [demoSession];
  PP.state.activeSession = demoSession;
  PP.state.teams = [
    {
      id: "demo-team-alpha",
      session_id: "demo-session-1",
      name: "Équipe Alpha",
      budget_initial: 100000,
      budget_current: 88500,
      carbon_score: 32.5,
      cannibalization_rate: 11.5
    },
    {
      id: "demo-team-beta",
      session_id: "demo-session-1",
      name: "Équipe Bêta",
      budget_initial: 100000,
      budget_current: 92000,
      carbon_score: 46.0,
      cannibalization_rate: 5.5
    }
  ];
  PP.state.selectedTeamId = "demo-team-alpha";
  PP.state.paradoxes = [
    {
      id: "demo-paradox-1",
      session_id: "demo-session-1",
      team_id: "demo-team-alpha",
      title: "Pénurie de composants critiques",
      description: "Votre fournisseur principal annonce +25 % sur les coûts ou 3 semaines de retard. Quel arbitrage proposez-vous ?",
      status: "open",
      created_at: new Date(Date.now() - 600000).toISOString()
    }
  ];
  PP.state.observations = [
    {
      id: "demo-obs-1",
      session_id: "demo-session-1",
      team_id: "demo-team-alpha",
      category: "gm_note",
      content: "[ARBITRAGE • Équilibre Rentabilité / RSE] Sourcing régional hybride — Nous sécurisons 60 % des volumes en Europe (-6 000 € de marge mais -3 tCO₂). (Crise : Pénurie de composants critiques)",
      created_at: new Date(Date.now() - 180000).toISOString()
    }
  ];
  PP.state.auditLogs = [
    {
      id: "demo-audit-1",
      action: "INIT_DEMO",
      table_name: "sessions",
      created_at: new Date().toISOString(),
      new_data: { info: "Session de démonstration isolée initialisée" }
    }
  ];
};


// Match new structured validations, with a strictly scoped historical fallback.
PP.feedbackValidated = fb => String(fb.content||"").startsWith("[FEEDBACK GM • VALIDÉ]");
PP.feedbackMatches = (fb,arb) => {
  if(fb.session_id!==arb.session_id || fb.team_id!==arb.team_id || !String(fb.content||"").startsWith("[FEEDBACK GM"))return false;
  if(fb.validated_arbitrage_id)return fb.validated_arbitrage_id===arb.id;
  const ref=String(fb.content).match(/\(Réf:([^)]+)\)$/)?.[1];
  if(ref===String(arb.id))return true;
  if(ref!==String(arb.id).slice(0,8))return false;
  // Do not infer a match if two historical arbitrages in the same team share a short reference.
  return PP.state.observations.filter(o=>o.session_id===arb.session_id&&o.team_id===arb.team_id&&String(o.content||"").startsWith("[ARBITRAGE")&&String(o.id).slice(0,8)===ref).length===1;
};
