/* =========================================================
   MODULE CONSOLE MAÎTRE DU JEU (GM v4.1 — Audit Lisible)
   ========================================================= */
window.PP = window.PP || {};

// Session controls are server-confirmed in live mode; do not optimistically
// change phase/status or claim success when RLS/network rejects the update.
PP.sessionControlSave = null;
PP.sessionControlScope = function () {
  const s=PP.state,session=s.activeSession;
  if(!session?.id || s.profile?.role!=="gm" || !(s.mode==="demo-gm" || (s.mode==="live" && s.user?.id)))return null;
  return {sessionId:session.id,mode:s.mode,route:PP.authRouteVersion,userId:s.user?.id||null};
};
PP.sessionControlMatches = (a,b) => !!a&&!!b&&a.sessionId===b.sessionId&&a.mode===b.mode&&a.route===b.route&&a.userId===b.userId;
PP.renderSessionControls = function () {
  const session=PP.state.activeSession,scope=PP.sessionControlScope();
  const pending=PP.sessionControlMatches(PP.sessionControlSave,scope);
  const disabled=!scope||pending;
  document.querySelectorAll("#gm-phase-pills .phase-btn").forEach(btn=>{
    btn.classList.toggle("active",Number(btn.dataset.phase)===Number(session?.current_phase||1));
    btn.disabled=disabled;
  });
  const pills=document.getElementById("gm-phase-pills");if(pills)pills.setAttribute("aria-busy",String(pending));
  const select=document.getElementById("gm-status-select");
  if(select){if(session)select.value=session.status||"running";select.disabled=disabled;select.setAttribute("aria-busy",String(pending));}
};
PP.changeSessionControl = async function (field,value) {
  const scope=PP.sessionControlScope();
  const valid=field==="current_phase" ? Number.isInteger(value)&&value>=1&&value<=4 : field==="status"&&["draft","running","paused","finished"].includes(value);
  if(!scope||!valid||PP.sessionControlMatches(PP.sessionControlSave,scope)){PP.renderSessionControls();return false;}
  const current=()=>PP.sessionControlMatches(scope,PP.sessionControlScope());
  if(PP.state.activeSession[field]===value){PP.renderSessionControls();return true;}
  const request={...scope};PP.sessionControlSave=request;PP.renderSessionControls();
  const name=field==="current_phase"?"Phase":"Statut";
  let confirmed=false;
  try{
    if(scope.mode==="live"){
      const {data,error}=await PP.state.supabase.from("sessions").update({[field]:value}).eq("id",scope.sessionId).select("id,current_phase,status").single();
      if(error||data?.id!==scope.sessionId||data?.[field]!==value)throw Error(error?.message||"Modification non confirmée par le serveur.");
    }
    if(!current())return false;
    PP.state.activeSession[field]=value;
    confirmed=true;PP.renderGM();
    PP.showToast(field==="current_phase"?`Passage en Phase ${value}`:`Statut session : ${value}`,"info");
    // Refresh only after the write was independently confirmed. A refresh outage
    // is not a failure of the original write, which has already succeeded.
    if(scope.mode==="live")try{await PP.refreshAllData();}catch{if(current())PP.showToast(`${name} enregistré(e), actualisation momentanément indisponible.`,"info");}
    return true;
  }catch(error){
    if(current()){PP.renderSessionControls();PP.showToast(confirmed?`${name} confirmé(e), actualisation momentanément indisponible.`:`${name} non enregistré(e) : ${error?.message||"écriture non confirmée"}. Réessayez.`,confirmed?"info":"error");}
    return confirmed;
  }finally{
    if(PP.sessionControlSave===request){PP.sessionControlSave=null;PP.renderSessionControls();}
  }
};

PP.renderGM = function () {
  if(PP.state.mode==="live" && PP.state.profile?.role!=="gm")return;
  const session = PP.state.activeSession;
  const teams = PP.state.teams || [];
  const paradoxes = PP.state.paradoxes || [];
  const observations = PP.state.observations || [];

  // 1. Sélecteur de session dans la topbar
  const sessSelect = document.getElementById("gm-session-select");
  if (sessSelect) {
    sessSelect.innerHTML = (PP.state.sessions || [])
      .map((s) => `<option value="${s.id}" ${session && s.id === session.id ? "selected" : ""}>${PP.escapeHtml(s.name)}</option>`)
      .join("");
  }

  // 2. Phase & Statut
  PP.renderSessionControls();

  // 3. Bouton Verrouillage Strict
  const lockBtn = document.getElementById("gm-strict-lock-btn");
  if (lockBtn) {
    if (PP.state.strictLock) {
      lockBtn.classList.add("locked");
      lockBtn.textContent = "🔒 Verrouillé à 00:00";
    } else {
      lockBtn.classList.remove("locked");
      lockBtn.textContent = "🔓 Libre à 00:00";
    }
  }

  // 4. KPIs Globaux
  const avgBudget = teams.length
    ? Math.round(teams.reduce((acc, t) => acc + Number(t.budget_current || 0), 0) / teams.length)
    : 0;
  const avgCarbon = teams.length
    ? (teams.reduce((acc, t) => acc + Number(t.carbon_score || 0), 0) / teams.length).toFixed(1)
    : "0.0";
  const openParadoxes = paradoxes.filter((p) => p.status === "open");

  document.getElementById("gm-kpi-budget").textContent = PP.formatMoney(avgBudget);
  document.getElementById("gm-kpi-carbon").innerHTML = `${avgCarbon} <small>tCO₂</small>`;
  document.getElementById("gm-kpi-paradoxes").textContent = String(openParadoxes.length);

  // Badges onglets
  const openBadge = document.getElementById("gm-open-paradox-count");
  if (openBadge) {
    openBadge.textContent = String(openParadoxes.length);
    openBadge.classList.toggle("hidden", openParadoxes.length === 0);
  }

  // 5. Cartes Équipes
  PP.renderGMTeams(teams);

  // 6. Paradoxes & Sélecteurs d'équipes
  PP.populateGMTeamSelects(teams);
  PP.renderGMParadoxes(paradoxes, teams);

  // 7. Boîte de réception Arbitrages, Alertes IA & Notes
  PP.renderGMInbox(observations, teams);

  // 8. Studio
  if (PP.renderStudio) PP.renderStudio();
  PP.genericEngineRefresh?.("gm");

  // 9. Audit
  PP.renderGMAudit();
  PP.adminRender?.();
  PP.notificationOnRender?.();
  PP.messagesEnsureSync?.();
};

PP.renderGMTeams = function (teams) {
  const grid = document.getElementById("gm-teams-grid");
  if (!grid) return;

  if (teams.length === 0) {
    grid.innerHTML = `<div class="glass-card panel-card"><p class="muted-text">Aucune équipe dans cette session. Cliquez sur « + Nouvelle équipe ».</p></div>`;
    return;
  }

  grid.innerHTML = teams.map((t) => {
    const budgetInit = Number(t.budget_initial || 100000);
    const budgetCurr = Number(t.budget_current ?? budgetInit);
    const budgetPct = Math.max(0, Math.min(100, Math.round((budgetCurr / budgetInit) * 100)));

    const carbon = Number(t.carbon_score ?? 0);
    const carbonPct = Math.max(0, Math.min(100, carbon));
    const carbonColor = carbon > 75 ? "red" : carbon > 40 ? "amber" : "green";

    const cannib = Number(t.cannibalization_rate ?? 0);
    const health = PP.getTeamHealth(t);

    return `
      <div class="glass-card team-gm-card">
        <div class="team-card-header">
          <div class="team-card-title">
            <div class="team-avatar">ÉQ</div>
            <div>
              <h3>${PP.escapeHtml(t.name)}</h3>
              <span class="muted-text">Budget initial : ${PP.formatMoney(budgetInit)}</span>
            </div>
          </div>
          <span class="health-badge ${health.level}">${health.label}</span>
        </div>

        <!-- Budget -->
        <div class="gm-metric-row">
          <div class="gm-metric-top">
            <span class="muted-text">Budget actuel</span>
            <div class="gm-metric-controls">
              <strong>${PP.formatMoney(budgetCurr)}</strong>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'budget_current', -2500)">-2.5k</button>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'budget_current', 2500)">+2.5k</button>
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill blue" style="width: ${budgetPct}%"></div>
          </div>
        </div>

        <!-- Carbone -->
        <div class="gm-metric-row">
          <div class="gm-metric-top">
            <span class="muted-text">Score Carbone (/100)</span>
            <div class="gm-metric-controls">
              <strong>${carbon.toFixed(1)} tCO₂</strong>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'carbon_score', -2.5)">-2.5</button>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'carbon_score', 2.5)">+2.5</button>
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${carbonColor}" style="width: ${carbonPct}%"></div>
          </div>
        </div>

        <!-- Cannibalisation -->
        <div class="gm-metric-row" style="margin-bottom:0;">
          <div class="gm-metric-top">
            <span class="muted-text">🔀 Taux de Cannibalisation</span>
            <div class="gm-metric-controls">
              <strong class="${cannib > 10 ? "accent-amber" : ""}">${cannib.toFixed(1)} %</strong>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'cannibalization_rate', -1)">-1%</button>
              <button type="button" class="adj-btn" onclick="PP.adjustTeamMetric('${t.id}', 'cannibalization_rate', 1)">+1%</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");
};

PP.populateGMTeamSelects = function (teams) {
  const paradoxTarget = document.getElementById("paradox-target-team");
  const noteTarget = document.getElementById("note-target-team");

  if (paradoxTarget) {
    const prev = paradoxTarget.value || "ALL";
    paradoxTarget.innerHTML = `<option value="ALL">📢 Toute la promotion (toutes les équipes)</option>` +
      teams.map((t) => `<option value="${t.id}">${PP.escapeHtml(t.name)}</option>`).join("");
    paradoxTarget.value = prev;
  }

  if (noteTarget) {
    const prev = noteTarget.value || "";
    noteTarget.innerHTML = `<option value="">Note générale (privée GM)</option>` +
      teams.map((t) => `<option value="${t.id}">${PP.escapeHtml(t.name)}</option>`).join("");
    noteTarget.value = prev;
  }
};

PP.renderGMParadoxes = function (paradoxes, teams) {
  const list = document.getElementById("gm-paradoxes-list");
  const badge = document.getElementById("gm-paradoxes-total-badge");
  if (badge) badge.textContent = String(paradoxes.length);
  if (!list) return;

  if (paradoxes.length === 0) {
    list.innerHTML = `<p class="muted-text">Aucun paradoxe déployé pour le moment.</p>`;
    return;
  }

  list.innerHTML = paradoxes.map((p) => {
    const team = teams.find((t) => t.id === p.team_id);
    const teamName = team ? team.name : "Équipe";
    const isOpen = p.status === "open";
    return `
      <div class="item-card ${isOpen ? "paradox-open" : "paradox-resolved"}">
        <div class="item-top-row">
          <span class="pill-counter ${isOpen ? "amber" : ""}">${PP.escapeHtml(teamName)} • ${isOpen ? "Ouvert" : "Clôturé"}</span>
          <span class="muted-text">${PP.formatTime(p.created_at)}</span>
        </div>
        <div class="item-title">${PP.escapeHtml(p.title)}</div>
        <div class="item-body">${PP.escapeHtml(p.description)}</div>
        <div class="item-actions-row">
          ${isOpen
            ? `<button type="button" class="btn btn-glass btn-sm" onclick="PP.toggleParadoxStatus('${p.id}', 'resolved')">✓ Marquer comme résolu</button>`
            : `<button type="button" class="btn btn-glass btn-sm" onclick="PP.toggleParadoxStatus('${p.id}', 'open')">↺ Réouvrir</button>`
          }
        </div>
      </div>
    `;
  }).join("");
};

PP.renderGMInbox = function (observations, teams) {
  const visibleObs = PP.dedupeIAObservations(observations).filter((o) => !String(o.content || "").startsWith("[SYS_CONFIG]"));

  const arbitrages = visibleObs.filter((o) => String(o.content || "").startsWith("[ARBITRAGE"));
  const feedbacks = visibleObs.filter((o) => String(o.content || "").startsWith("[FEEDBACK GM"));
  const iaAlerts = visibleObs.filter(
    (o) =>
      ((o.category === "ia_alert" || o.category === "ai_alert") || String(o.content || "").startsWith("Alerte IA")) &&
      !PP.state.dismissedIaIds.includes(o.id)
  );
  const gmNotes = visibleObs.filter(
    (o) =>
      !String(o.content || "").startsWith("[ARBITRAGE") &&
      !String(o.content || "").startsWith("[FEEDBACK GM") &&
      o.category !== "ia_alert" && o.category !== "ai_alert" &&
      !String(o.content || "").startsWith("Alerte IA")
  );

  const pendingArbs = arbitrages.filter(arb => !feedbacks.some(fb => PP.feedbackMatches(fb,arb) && PP.feedbackValidated(fb)));

  const pendingBadge = document.getElementById("gm-pending-arb-count");
  if (pendingBadge) {
    pendingBadge.textContent = String(pendingArbs.length);
    pendingBadge.classList.toggle("hidden", pendingArbs.length === 0);
  }

  document.getElementById("sub-count-arb").textContent = String(arbitrages.length);
  document.getElementById("sub-count-ia").textContent = String(iaAlerts.length);
  document.getElementById("sub-count-notes").textContent = String(gmNotes.length + feedbacks.length);

  // 1. Rendu Arbitrages
  const arbContainer = document.getElementById("inbox-arbitrages");
  if (arbContainer) {
    if (arbitrages.length === 0) {
      arbContainer.innerHTML = `<p class="muted-text">Aucun arbitrage soumis par les équipes pour le moment.</p>`;
    } else {
      arbContainer.innerHTML = arbitrages.map((arb) => {
        const team = teams.find((t) => t.id === arb.team_id);
        const teamName = team ? team.name : "Équipe";
        const relatedFeedbacks = feedbacks.filter(fb => PP.feedbackMatches(fb,arb));
        const isValidated = relatedFeedbacks.some(PP.feedbackValidated);

        return `
          <div class="item-card arb-card">
            <div class="item-top-row">
              <span class="pill-counter">📨 Arbitrage • ${PP.escapeHtml(teamName)}</span>
              <span class="muted-text">${PP.formatTime(arb.created_at)}</span>
            </div>
            <div class="item-body" style="color:var(--text-main); font-weight:500;">${PP.escapeHtml(arb.content)}</div>
            ${relatedFeedbacks.map((fb) => `
              <div class="gm-reply-box ${String(fb.content).includes("VALIDÉ") ? "validated" : ""}">
                ${PP.escapeHtml(fb.content)}
              </div>
            `).join("")}
            <div class="item-actions-row">
              ${!isValidated ? `
                <button type="button" class="btn btn-primary btn-sm" onclick="PP.openArbModal('${arb.id}', 'validate')">
                  ✓ Valider &amp; Appliquer impacts
                </button>
                <button type="button" class="btn btn-glass btn-sm" onclick="PP.openArbModal('${arb.id}', 'complement')">
                  ↩ Demander un complément
                </button>
              ` : `<span class="accent-green" style="font-size:0.82rem;">✓ Arbitrage validé et traité</span>`}
            </div>
          </div>
        `;
      }).join("");
    }
  }

  // 2. Rendu Alertes IA
  const iaContainer = document.getElementById("inbox-ia");
  if (iaContainer) {
    if (iaAlerts.length === 0) {
      iaContainer.innerHTML = `<p class="muted-text">Aucune alerte IA active. Cliquez sur « Lancer un diagnostic IA » pour analyser les jauges.</p>`;
    } else {
      iaContainer.innerHTML = iaAlerts.map((al) => {
        const team = teams.find((t) => t.id === al.team_id);
        return `
          <div class="item-card ia-card">
            <div class="item-top-row">
              <span class="pill-counter">✨ Alerte IA ${team ? "• " + PP.escapeHtml(team.name) : ""}</span>
              <span class="muted-text">${PP.formatTime(al.created_at)}</span>
            </div>
            <div class="item-body" style="color:var(--text-main);">${PP.escapeHtml(al.content)}</div>
            <div class="item-actions-row">
              <button type="button" class="btn btn-glass btn-sm" onclick="PP.dismissIaAlert('${al.id}')">
                ✓ Traiter / Archiver
              </button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  // 3. Rendu Notes & Feedbacks
  const notesContainer = document.getElementById("inbox-notes");
  if (notesContainer) {
    const combined = [...gmNotes, ...feedbacks].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (combined.length === 0) {
      notesContainer.innerHTML = `<p class="muted-text">Aucune observation pédagogique enregistrée.</p>`;
    } else {
      notesContainer.innerHTML = combined.map((n) => {
        const team = teams.find((t) => t.id === n.team_id);
        const isFb = String(n.content || "").startsWith("[FEEDBACK GM");
        return `
          <div class="item-card ${isFb ? "feedback-card" : ""}">
            <div class="item-top-row">
              <span class="pill-counter">${isFb ? "📤 Feedback GM" : "✎ Note GM"} ${team ? "• " + PP.escapeHtml(team.name) : "• Session"}</span>
              <span class="muted-text">${PP.formatTime(n.created_at)}</span>
            </div>
            <div class="item-body" style="color:var(--text-main);">${PP.escapeHtml(n.content)}</div>
          </div>
        `;
      }).join("");
    }
  }
};

/* =========================================================
   JOURNAL D'AUDIT LISIBLE (TRADUCTION HUMAINE + DÉTAILS JSON)
   ========================================================= */
PP.formatAuditEntry = function (log) {
  const teams = PP.state.teams || [];
  const data = log.new_data || log.old_data || {};
  const action = String(log.action || "UPDATE").toUpperCase();
  const table = String(log.table_name || "").toLowerCase();

  const statusLabels = {
    pending: "En attente",
    running: "En cours",
    paused: "En pause",
    finished: "Terminée",
    open: "Ouvert",
    resolved: "Clôturé",
    locked: "Verrouillé"
  };

  const findTeamName = (teamId) => {
    if (!teamId) return null;
    const t = teams.find((x) => x.id === teamId);
    return t ? t.name : "Équipe";
  };

  if (table === "sessions") {
    const phase = data.current_phase ? `Phase ${data.current_phase}` : "";
    const st = statusLabels[data.status] || data.status || "";
    const sessionName = data.name ? `« ${data.name} »` : "Session";
    const verb = action === "INSERT" ? "Session créée" : "Session mise à jour";
    const details = [phase, st ? `Statut : ${st}` : ""].filter(Boolean).join(" • ");
    return {
      badge: "🎯 Session",
      badgeClass: "",
      title: `${verb} — ${sessionName}`,
      description: details || "Paramètres de session modifiés."
    };
  }

  if (table === "teams") {
    const name = data.name || findTeamName(data.id) || "Équipe";
    const budget = data.budget_current !== undefined ? PP.formatMoney(data.budget_current) : null;
    const carbon = data.carbon_score !== undefined ? `${Number(data.carbon_score).toFixed(1)} tCO₂` : null;
    const cannib = data.cannibalization_rate !== undefined ? `${Number(data.cannibalization_rate).toFixed(1)} %` : null;
    const metrics = [
      budget ? `Budget : ${budget}` : "",
      carbon ? `Carbone : ${carbon}` : "",
      cannib ? `Cannib. : ${cannib}` : ""
    ].filter(Boolean).join(" • ");
    return {
      badge: action === "INSERT" ? "➕ Nouvelle équipe" : "📊 Jauges équipe",
      badgeClass: "",
      title: name,
      description: metrics || "Données d'équipe mises à jour."
    };
  }

  if (table === "paradoxes") {
    const teamName = findTeamName(data.team_id);
    const st = statusLabels[data.status] || data.status || "";
    const title = data.title || "Paradoxe";
    return {
      badge: "⚡ Paradoxe",
      badgeClass: data.status === "open" ? "amber" : "",
      title: `${title}${teamName ? ` (${teamName})` : ""}`,
      description: `${action === "INSERT" ? "Déployé" : "Statut"} : ${st || "mis à jour"}${data.description ? ` — ${String(data.description).slice(0, 120)}` : ""}`
    };
  }

  if (table === "observations") {
    const content = String(data.content || "");
    const teamName = findTeamName(data.team_id);
    if (content.startsWith("[SYS_CONFIG]")) {
      const isLocked = content.includes("true");
      return {
        badge: "⚙️ Configuration",
        badgeClass: "",
        title: `Verrouillage strict à 00:00 ${isLocked ? "activé" : "désactivé"}`,
        description: "Paramètre système enregistré sur la session."
      };
    }
    const isArb = content.startsWith("[ARBITRAGE");
    const isFb = content.startsWith("[FEEDBACK GM");
    const isIa = (data.category === "ia_alert" || data.category === "ai_alert") || content.startsWith("Alerte IA");
    return {
      badge: isArb ? "📨 Arbitrage" : isFb ? "📤 Feedback GM" : isIa ? "✨ Alerte IA" : "✎ Note",
      badgeClass: isArb ? "amber" : "",
      title: teamName ? `${teamName}` : "Observation de session",
      description: content.slice(0, 180) + (content.length > 180 ? "…" : "")
    };
  }

  if (table === "user_access_rules" || table === "profiles") {
    const email = data.email || data.display_name || "Utilisateur";
    const roleLabel = data.role === "gm" ? "Maître du Jeu" : "Équipe";
    return {
      badge: "🔐 Droits d'accès",
      badgeClass: "",
      title: `${email} → ${roleLabel}`,
      description: data.active === false ? "Accès suspendu" : "Accès actif"
    };
  }

  return {
    badge: `${action} • ${table || "Système"}`,
    badgeClass: "",
    title: `Événement ${table || "base de données"}`,
    description: "Modification enregistrée dans le journal immuable."
  };
};

PP.renderGMAudit = function () {
  const list = document.getElementById("gm-audit-list");
  if (!list) return;
  const logs = PP.state.auditLogs || [];
  if (logs.length === 0) {
    list.innerHTML = `<p class="muted-text">Aucune trace d'audit enregistrée.</p>`;
    return;
  }

  list.innerHTML = logs.map((log) => {
    const info = PP.formatAuditEntry(log);
    const rawJson = log.new_data ? JSON.stringify(log.new_data, null, 2) : "";
    return `
      <div class="item-card">
        <div class="item-top-row">
          <span class="pill-counter ${info.badgeClass}">${PP.escapeHtml(info.badge)}</span>
          <span class="muted-text">${PP.formatTime(log.created_at)}</span>
        </div>
        <div class="item-title">${PP.escapeHtml(info.title)}</div>
        <div class="item-body">${PP.escapeHtml(info.description)}</div>
        ${rawJson ? `
          <details style="margin-top:8px;">
            <summary class="muted-text" style="cursor:pointer; font-size:0.76rem;">Voir détails techniques (JSON)</summary>
            <pre style="margin-top:6px; padding:10px; border-radius:10px; background:rgba(15,23,42,0.06); font-size:0.72rem; overflow-x:auto; white-space:pre-wrap; word-break:break-word;">${PP.escapeHtml(rawJson)}</pre>
          </details>
        ` : ""}
      </div>
    `;
  }).join("");
};

/* =========================================================
   ACTIONS GM (BASE SUPABASE & DÉMO)
   ========================================================= */
PP.adjustTeamMetric = async function (teamId, field, delta) {
  const team = PP.state.teams.find((t) => t.id === teamId);
  if (!team) return;

  let nextVal = Number(team[field] || 0) + delta;
  if (field === "budget_current") nextVal = Math.max(0, nextVal);
  if (field === "carbon_score") nextVal = Math.max(0, Math.min(100, Number(nextVal.toFixed(1))));
  if (field === "cannibalization_rate") nextVal = Math.max(0, Math.min(100, Number(nextVal.toFixed(1))));

  team[field] = nextVal;
  PP.renderGM();

  if (PP.state.mode === "live") {
    const { error } = await PP.state.supabase
      .from("teams")
      .update({ [field]: nextVal })
      .eq("id", teamId);

    if (error) {
      PP.showToast("Erreur Supabase : " + error.message, "error");
      await PP.refreshAllData();
    }
  }
};

PP.deployParadoxToTarget = async function (targetTeamId, title, description) {
  const session = PP.state.activeSession;
  const teams = PP.state.teams || [];
  if (!session) return;

  const targetTeams = targetTeamId === "ALL" ? teams : teams.filter((t) => t.id === targetTeamId);
  if (targetTeams.length === 0) {
    PP.showToast("Aucune équipe cible trouvée", "warning");
    return;
  }

  if (PP.state.mode === "live") {
    const rows = targetTeams.map((t) => ({
      session_id: session.id,
      team_id: t.id,
      title,
      description,
      status: "open"
    }));
    const { error } = await PP.state.supabase.from("paradoxes").insert(rows);
    if (error) {
      PP.showToast("Erreur création paradoxe : " + error.message, "error");
      return;
    }
    await PP.refreshAllData();
  } else {
    targetTeams.forEach((t, idx) => {
      PP.state.paradoxes.unshift({
        id: "demo-p-" + Date.now() + "-" + idx,
        session_id: session.id,
        team_id: t.id,
        title,
        description,
        status: "open",
        created_at: new Date().toISOString()
      });
    });
    PP.renderGM();
  }

  PP.showToast(
    targetTeamId === "ALL"
      ? `Paradoxe déployé aux ${targetTeams.length} équipes !`
      : `Paradoxe déployé à ${targetTeams[0].name} !`,
    "success"
  );
};

PP.toggleParadoxStatus = async function (paradoxId, newStatus) {
  if (PP.state.mode === "live") {
    const { error } = await PP.state.supabase
      .from("paradoxes")
      .update({ status: newStatus })
      .eq("id", paradoxId);
    if (error) {
      PP.showToast("Erreur : " + error.message, "error");
      return;
    }
    await PP.refreshAllData();
  } else {
    const p = PP.state.paradoxes.find((x) => x.id === paradoxId);
    if (p) p.status = newStatus;
    PP.renderGM();
  }
  PP.showToast(newStatus === "resolved" ? "Paradoxe clôturé" : "Paradoxe réouvert", "info");
};

PP.runIADiagnostic = async function () {
  if (PP.diagnosticInProgress) return;
  const session = PP.state.activeSession;
  if (!session) return;
  PP.diagnosticInProgress = true;
  const mode = PP.state.mode;
  const routeVersion = PP.authRouteVersion;
  const isCurrent = () => PP.state.mode === mode && PP.authRouteVersion === routeVersion && PP.state.activeSession?.id === session.id;
  try {
    let existing = PP.state.observations || [];
    if (mode === "live") {
      const { data, error } = await PP.state.supabase.from("observations")
        .select("session_id,team_id,category,content").eq("session_id", session.id);
      if (!isCurrent()) return;
      if (error) {
        PP.showToast("Erreur diagnostic IA : " + error.message, "error");
        return;
      }
      existing = data || [];
    }
    const existingKeys = new Set(existing.map(PP.iaAlertKey).filter((key) => key !== null));
    const newAlerts = [];
    const enqueue = (teamId, content) => {
      const key = PP.iaAlertKey({ session_id: session.id, team_id: teamId, category: "ai_alert", content });
      if (existingKeys.has(key)) return;
      existingKeys.add(key);
      newAlerts.push({ team_id: teamId, content });
    };
    const teams = PP.state.teams || [];

    teams.forEach((t) => {
      const budget = Number(t.budget_current || 0);
      const carbon = Number(t.carbon_score || 0);
      const cannib = Number(t.cannibalization_rate || 0);

      if (carbon > 40) {
        const msg = `Alerte IA [Carbone] : ${t.name} dépasse le seuil critique (${carbon.toFixed(1)} tCO₂ > 40).`;
        enqueue(t.id, msg);
      }
      if (budget < 60000) {
        const msg = `Alerte IA [Budget] : ${t.name} passe sous le seuil de sécurité (${PP.formatMoney(budget)} < 60 000 €).`;
        enqueue(t.id, msg);
      }
      if (cannib > 10) {
        const msg = `Alerte IA [Cannibalisation] : ${t.name} atteint ${cannib.toFixed(1)} % (> 10 %).`;
        enqueue(t.id, msg);
      }
    });

    if (newAlerts.length === 0) {
      PP.showToast("Diagnostic IA : aucune nouvelle alerte à signaler", "info");
      return;
    }

    if (PP.state.mode === "live") {
      const rows = newAlerts.map((a) => ({
        session_id: session.id,
        team_id: a.team_id,
        author_id: PP.state.user ? PP.state.user.id : null,
        category: "ai_alert",
        content: a.content
      }));
      const { error } = await PP.state.supabase.from("observations").insert(rows);
      if (!isCurrent()) return;
      if (error) {
        PP.showToast("Erreur diagnostic IA : " + error.message, "error");
        return;
      }
      await PP.refreshAllData();
    } else {
      newAlerts.forEach((a, i) => {
        PP.state.observations.unshift({
          id: "demo-ia-" + Date.now() + "-" + i,
          session_id: session.id,
          team_id: a.team_id,
          category: "ai_alert",
          content: a.content,
          created_at: new Date().toISOString()
        });
      });
      PP.renderGM();
    }

    if (isCurrent()) PP.showToast(`${newAlerts.length} nouvelle(s) alerte(s) IA générée(s)`, "success");
  } catch (error) {
    if (isCurrent()) PP.showToast("Erreur diagnostic IA : " + error.message, "error");
  } finally {
    PP.diagnosticInProgress = false;
  }
};

PP.dismissIaAlert = function (obsId) {
  if (!PP.state.dismissedIaIds.includes(obsId)) {
    PP.state.dismissedIaIds.push(obsId);
    localStorage.setItem("pp_dismissed_ia", JSON.stringify(PP.state.dismissedIaIds));
  }
  PP.renderGM();
  PP.showToast("Alerte IA archivée", "info");
};

PP.openArbModal = function (arbId, mode) {
  const arb = PP.state.observations.find((o) => o.id === arbId);
  if (!arb) return;
  const team = PP.state.teams.find((t) => t.id === arb.team_id);
  if (PP.state.observations.some(fb => PP.feedbackMatches(fb,arb) && PP.feedbackValidated(fb))) { PP.showToast("Arbitrage déjà validé.", "info"); return; }
  PP.arbitrageReviewRequest = null;

  document.getElementById("modal-arb-id").value = arb.id;
  document.getElementById("modal-arb-team-id").value = arb.team_id || "";
  document.getElementById("modal-arb-mode").value = mode;
  document.getElementById("modal-arb-title").textContent =
    mode === "validate"
      ? `Valider l'arbitrage — ${team ? team.name : "Équipe"}`
      : `Demander un complément — ${team ? team.name : "Équipe"}`;
  document.getElementById("modal-arb-summary").textContent = arb.content;

  document.getElementById("modal-arb-impacts-fields").classList.toggle("hidden", mode !== "validate");
  document.getElementById("imp-budget").value = 0;
  document.getElementById("imp-carbon").value = 0;
  document.getElementById("imp-cannib").value = 0;
  document.getElementById("imp-feedback-msg").value =
    mode === "validate"
      ? "Arbitrage validé. Les impacts ont été appliqués à vos indicateurs."
      : "Merci de préciser et chiffrer l'impact budgétaire et carbone de cette proposition.";

  PP.openModal("modal-validate-arb");
};

PP.exportDebriefingPDF = function (internal = false) {
  if (PP.state.profile?.role !== "gm") return;
  internal = internal === true;
  const session = PP.state.activeSession;
  const teams = PP.state.teams || [];
  const observations = (PP.state.observations || []).filter(o => {
    if (o.session_id !== session?.id) return false;
    const content = String(o.content || "");
    return !content.startsWith("[SYS_CONFIG]") && (internal || content.startsWith("[ARBITRAGE") || content.startsWith("[FEEDBACK GM") || content.startsWith("[ANNONCE]"));
  });

  const printArea = document.getElementById("pdf-print-area");
  if (!printArea) return;

  printArea.innerHTML = `
    <h1 style="margin-bottom:4px;">Project Paradox — ${internal ? "Rapport interne CONFIDENTIEL" : "Débriefing partageable"}</h1>
    <p style="color:#555; margin-bottom:20px;">Session : <strong>${PP.escapeHtml(session ? session.name : "")}</strong> • Phase ${session ? session.current_phase : 1}/4 • Édité le ${new Date().toLocaleDateString("fr-FR")}</p>
    <h2>1. Synthèse des Équipes</h2>
    <table border="1" cellspacing="0" cellpadding="8" style="width:100%; border-collapse:collapse; margin-bottom:22px; font-size:13px;">
      <thead style="background:#f1f5f9;">
        <tr>
          <th align="left">Équipe</th>
          <th align="right">Budget Initial</th>
          <th align="right">Budget Final</th>
          <th align="right">Score Carbone</th>
          <th align="right">Cannibalisation</th>
          <th align="left">Statut</th>
        </tr>
      </thead>
      <tbody>
        ${teams.map((t) => {
          const h = PP.getTeamHealth(t);
          return `
            <tr>
              <td><strong>${PP.escapeHtml(t.name)}</strong></td>
              <td align="right">${PP.formatMoney(t.budget_initial)}</td>
              <td align="right">${PP.formatMoney(t.budget_current)}</td>
              <td align="right">${Number(t.carbon_score).toFixed(1)} tCO₂</td>
              <td align="right">${Number(t.cannibalization_rate).toFixed(1)} %</td>
              <td>${PP.escapeHtml(h.label)}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
    <h2>2. Journal des arbitrages et retours${internal ? " (avec notes internes)" : ""}</h2>
    <ul style="font-size:13px; line-height:1.5;">
      ${observations.map((o) => {
        const t = teams.find((x) => x.id === o.team_id);
        return `<li style="margin-bottom:8px;"><strong>[${PP.formatTime(o.created_at)} • ${t ? PP.escapeHtml(t.name) : "Session"}]</strong> ${PP.escapeHtml(o.content)}</li>`;
      }).join("")}
    </ul>
    ${PP.vigie?.debriefHtml(session,teams,observations) || ""}
  `;

  window.print();
};

PP.bindGMEvents = function () {
  document.querySelectorAll("#gm-nav-tabs .nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#gm-nav-tabs .nav-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("#gm-view .tab-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      const target = document.getElementById(btn.dataset.tab);
      if (target) target.classList.remove("hidden");
    });
  });

  document.querySelectorAll("#gm-inbox-subtabs .sub-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#gm-inbox-subtabs .sub-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("#gm-tab-inbox .subtab-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      const target = document.getElementById(btn.dataset.subtab);
      if (target) target.classList.remove("hidden");
    });
  });

  const sessSelect = document.getElementById("gm-session-select");
  if (sessSelect) {
    sessSelect.addEventListener("change", (e) => PP.switchActiveSession(e.target.value));
  }

  document.querySelectorAll("#gm-phase-pills .phase-btn").forEach(btn=>{
    btn.addEventListener("click",()=>PP.changeSessionControl("current_phase",Number(btn.dataset.phase)));
  });
  const statusSelect=document.getElementById("gm-status-select");
  statusSelect?.addEventListener("change",e=>PP.changeSessionControl("status",e.target.value));

  for(const action of ["toggle","minus","plus","reset"]){
    document.getElementById("gm-timer-"+action).addEventListener("click",()=>PP.changeTimer(action));
  }

  document.getElementById("gm-strict-lock-btn").addEventListener("click", async () => {
    PP.state.strictLock = !PP.state.strictLock;
    PP.renderGM();
    if (PP.state.mode === "live" && PP.state.activeSession) {
      await PP.state.supabase.from("observations").insert({
        session_id: PP.state.activeSession.id,
        author_id: PP.state.user ? PP.state.user.id : null,
        category: "note",
        content: `[SYS_CONFIG] {"strict_lock": ${PP.state.strictLock}}`
      });
    }
    PP.showToast(
      PP.state.strictLock
        ? "Verrouillage strict activé : soumissions bloquées à 00:00"
        : "Verrouillage strict désactivé",
      "info"
    );
  });

  document.getElementById("btn-export-pdf").addEventListener("click", () => PP.exportDebriefingPDF(false));
  document.getElementById("btn-export-internal-pdf")?.addEventListener("click", () => { if (window.confirm("Rapport interne : inclut les notes confidentielles du Maître du Jeu. Ne pas transmettre aux étudiants. Continuer ?")) PP.exportDebriefingPDF(true); });

  document.getElementById("btn-switch-to-team").addEventListener("click", () => {
    PP.adminClearCredentials?.();
    document.getElementById("gm-view").classList.add("hidden");
    document.getElementById("team-view").classList.remove("hidden");
    document.getElementById("btn-back-to-gm").classList.remove("hidden");
    document.getElementById("team-conn-badge").innerHTML = PP.state.mode === "live" ? `<span class="dot"></span> Aperçu GM · Live` : `<span class="dot"></span> Mode Démo isolé`;
    PP.renderTeam();
  });

  const openNewTeam = () => PP.openModal("modal-new-team");
  document.getElementById("btn-open-new-team-modal").addEventListener("click", openNewTeam);
  const studioAddTeamBtn = document.getElementById("btn-studio-add-team");
  if (studioAddTeamBtn) studioAddTeamBtn.addEventListener("click", openNewTeam);

  document.getElementById("form-modal-new-team").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("new-team-name").value.trim();
    const budget = Number(document.getElementById("new-team-budget").value || 100000);
    const carbon = Number(document.getElementById("new-team-carbon").value || 30);
    const cannib = Number(document.getElementById("new-team-cannib").value || 5);
    if (!name || !PP.state.activeSession) return;

    if (PP.state.mode === "live") {
      const { error } = await PP.state.supabase.from("teams").insert({
        session_id: PP.state.activeSession.id,
        name,
        budget_initial: budget,
        budget_current: budget,
        carbon_score: carbon,
        cannibalization_rate: cannib
      });
      if (error) {
        PP.showToast("Erreur création équipe : " + error.message, "error");
        return;
      }
      await PP.refreshAllData();
    } else {
      PP.state.teams.push({
        id: "demo-team-" + Date.now(),
        session_id: PP.state.activeSession.id,
        name,
        budget_initial: budget,
        budget_current: budget,
        carbon_score: carbon,
        cannibalization_rate: cannib
      });
      PP.renderGM();
    }
    e.target.reset();
    PP.closeAllModals();
    if(!document.getElementById("gm-tab-admin")?.classList.contains("hidden")) await PP.adminLoad?.();
    PP.showToast(`${name} ajoutée à la session`, "success");
  });

  document.getElementById("create-paradox-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const targetId = document.getElementById("paradox-target-team").value;
    const title = document.getElementById("paradox-title").value.trim();
    const desc = document.getElementById("paradox-desc").value.trim();
    if (!title || !desc) return;

    await PP.deployParadoxToTarget(targetId, title, desc);
    e.target.reset();
  });

  document.getElementById("btn-run-ia-diag").addEventListener("click", PP.runIADiagnostic);

  document.getElementById("create-note-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const teamId = document.getElementById("note-target-team").value || null;
    const content = document.getElementById("note-content").value.trim();
    if (!content || !PP.state.activeSession) return;

    if (PP.state.mode === "live") {
      const { error } = await PP.state.supabase.from("observations").insert({
        session_id: PP.state.activeSession.id,
        team_id: teamId,
        author_id: PP.state.user ? PP.state.user.id : null,
        category: "note",
        content
      });
      if (error) {
        PP.showToast("Erreur : " + error.message, "error");
        return;
      }
      await PP.refreshAllData();
    } else {
      PP.state.observations.unshift({
        id: "demo-note-" + Date.now(),
        session_id: PP.state.activeSession.id,
        team_id: teamId,
        category: "note",
        content,
        created_at: new Date().toISOString()
      });
      PP.renderGM();
    }
    e.target.reset();
    PP.showToast("Observation enregistrée", "success");
  });

  document.getElementById("form-modal-validate-arb").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (PP.arbitrageReviewBusy || PP.state.profile?.role !== "gm") return;
    const arbId = document.getElementById("modal-arb-id").value;
    const teamId = document.getElementById("modal-arb-team-id").value;
    const validate = document.getElementById("modal-arb-mode").value === "validate";
    const message = document.getElementById("imp-feedback-msg").value.trim();
    const arb = PP.state.observations.find(o => o.id === arbId);
    const session = PP.state.activeSession;
    if (!arb || !session || arb.session_id !== session.id || arb.team_id !== teamId || !message) return;
    if (PP.state.observations.some(fb => PP.feedbackMatches(fb,arb) && PP.feedbackValidated(fb))) {
      PP.showToast("Arbitrage déjà validé.", "info"); return;
    }
    const dBudget = validate ? Number(document.getElementById("imp-budget").value || 0) : 0;
    const dCarbon = validate ? Number(document.getElementById("imp-carbon").value || 0) : 0;
    const dCannib = validate ? Number(document.getElementById("imp-cannib").value || 0) : 0;
    const close = validate && document.getElementById("imp-close-paradox").checked;
    if (![dBudget,dCarbon,dCannib].every(Number.isFinite) || Math.abs(dBudget)>100000000 || Math.abs(dCarbon)>100 || Math.abs(dCannib)>100) {
      PP.showToast("Impacts invalides.", "error"); return;
    }
    const args = {p_arbitrage:arbId,p_session:session.id,p_team:teamId,p_validate:validate,p_message:message,p_budget:dBudget,p_carbon:dCarbon,p_cannib:dCannib,p_close:close};
    const signature=JSON.stringify(args);
    if(PP.arbitrageReviewRequest?.signature!==signature)PP.arbitrageReviewRequest={signature,id:crypto.randomUUID()};
    args.p_request=PP.arbitrageReviewRequest.id;
    const mode=PP.state.mode,route=PP.authRouteVersion;
    const current=()=>PP.state.mode===mode && PP.authRouteVersion===route && PP.state.activeSession?.id===session.id;
    const button=e.target.querySelector('button[type="submit"]');
    PP.arbitrageReviewBusy=true;if(button)button.disabled=true;
    try {
      if(mode==="live"){
        const {data,error}=await PP.state.supabase.rpc("pp_review_arbitrage",args);
        if(error || !["recorded","already_recorded","already_validated"].includes(data))throw Error(error?.message||"Réponse serveur non confirmée.");
        if(!current())return;
        if(data==="already_validated")PP.showToast("Arbitrage déjà validé : aucun impact supplémentaire.","info");
        else PP.showToast("Retour confirmé par le serveur !","success");
        PP.closeAllModals();PP.arbitrageReviewRequest=null;
        try{await PP.refreshAllData();}catch{if(current())PP.showToast("Retour enregistré, actualisation momentanément indisponible.","info");}
      } else {
        const team=PP.state.teams.find(t=>t.id===teamId);
        if(!team)throw Error("Équipe introuvable.");
        const match=String(arb.content||"").match(/\(Crise\s*:\s*([^)]+)\)$/i);
        const crises=close&&match?PP.state.paradoxes.filter(p=>p.team_id===teamId&&p.session_id===session.id&&p.status==="open"&&p.title.trim().toLowerCase()===match[1].trim().toLowerCase()):[];
        if(crises.length>1)throw Error("Plusieurs crises de même titre.");
        if(validate){
          Object.assign(team,{budget_current:Math.max(0,Number(team.budget_current||0)+dBudget),carbon_score:Math.max(0,Math.min(100,Number((Number(team.carbon_score||0)+dCarbon).toFixed(1)))),cannibalization_rate:Math.max(0,Math.min(100,Number((Number(team.cannibalization_rate||0)+dCannib).toFixed(1))))});
          if(crises.length===1)crises[0].status="resolved";
        }
        PP.state.observations.unshift({id:args.p_request,session_id:session.id,team_id:teamId,category:"note",content:`[FEEDBACK GM • ${validate?"VALIDÉ":"COMPLÉMENT"}] ${message} (Réf:${arbId})`,validated_arbitrage_id:validate?arbId:null,created_at:new Date().toISOString()});
        PP.renderGM();PP.closeAllModals();PP.arbitrageReviewRequest=null;PP.showToast("Retour enregistré dans la démo.","success");
      }
    } catch(error) {
      if(current())PP.showToast("Retour non confirmé : "+error.message+" — réessayez, les impacts ne seront pas doublés.","error");
    } finally {PP.arbitrageReviewBusy=false;if(button)button.disabled=false;}
  });

  document.getElementById("btn-refresh-audit").addEventListener("click", () => PP.refreshAllData());
};
