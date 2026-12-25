/* =========================================================
   MODULE INTERFACE ÉQUIPE (JOUEURS v4)
   ========================================================= */
window.PP = window.PP || {};

PP.ROADMAPS = {
  1: {
    title: "🧭 Feuille de route de la Phase 1",
    subtitle: "Diagnostic & Positionnement Initial — Cochez vos jalons d'équipe",
    steps: [
      { id: "p1-1", title: "🔍 Analyser vos jauges", desc: "Évaluez votre marge de manœuvre budgétaire et votre point de départ carbone." },
      { id: "p1-2", title: "🎯 Définir le cap RSE", desc: "Choisissez votre posture entre rentabilité immédiate et décarbonation." },
      { id: "p1-3", title: "💬 Premier arbitrage", desc: "Préparez votre réponse argumentée aux premiers paradoxes débloqués par le GM." }
    ]
  },
  2: {
    title: "🧭 Feuille de route de la Phase 2",
    subtitle: "Déploiement & Gestion des Tensions — Cochez vos jalons d'équipe",
    steps: [
      { id: "p2-1", title: "⚖️ Maîtriser la cannibalisation", desc: "Surveillez l'érosion de vos offres historiques sous le seuil des 10 %." },
      { id: "p2-2", title: "🌿 Contenir le score carbone", desc: "Évitez le franchissement du seuil de vigilance à 40 tCO₂." },
      { id: "p2-3", title: "📊 Chiffrer vos décisions", desc: "Appuyez chaque arbitrage sur un calcul coût / impact carbone." }
    ]
  },
  3: {
    title: "🧭 Feuille de route de la Phase 3",
    subtitle: "Ruptures & Résilience Stratégique — Cochez vos jalons d'équipe",
    steps: [
      { id: "p3-1", title: "🛡 Sécuriser la trésorerie", desc: "Préservez un matelas supérieur à 60 000 € face aux chocs externes." },
      { id: "p3-2", title: "⚡ Réagir aux crises majeures", desc: "Priorisez les paradoxes critiques avant la fin du compte à rebours." },
      { id: "p3-3", title: "🤝 Alignement d'équipe", desc: "Validez collectivement la cohérence de votre trajectoire." }
    ]
  },
  4: {
    title: "🧭 Feuille de route de la Phase 4",
    subtitle: "Consolidation & Préparation du Débriefing — Cochez vos jalons d'équipe",
    steps: [
      { id: "p4-1", title: "🏁 Derniers arbitrages", desc: "Clôturez les dernières crises ouvertes avant l'arrêt du chrono." },
      { id: "p4-2", title: "📈 Bilan des 3 indicateurs", desc: "Préparez l'explication de vos écarts Budget / Carbone / Marché." },
      { id: "p4-3", title: "🎤 Pitch de soutenance", desc: "Synthétisez vos choix clés pour le débriefing avec le Maître du Jeu." }
    ]
  }
};

PP.isTeamSubmissionLocked = function () {
  if(PP.isCandide?.())return {locked:true,reason:"Consultation Candide : les arbitrages ne sont pas modifiables."};
  const session = PP.state.activeSession;
  if (!session) return { locked:true,reason:"Aucune session accessible." };
  if (session.status !== "running") {
    return {
      locked: true,
      reason: session.status === "paused"
        ? "La simulation est actuellement en pause : la soumission d'arbitrages est temporairement verrouillée."
        : session.status === "finished" ? "La simulation est terminée : les arbitrages sont désormais clôturés." : "La promotion n’a pas encore commencé."
    };
  }
  if (PP.state.strictLock && PP.state.timerSeconds <= 0) {
    return {
      locked: true,
      reason: "Temps écoulé (00:00) : le Maître du Jeu a activé le verrouillage strict des arbitrages."
    };
  }
  return { locked: false, reason: "" };
};

PP.renderTeam = function () {
  const session = PP.state.activeSession;
  const candide=Boolean(PP.isCandide?.());
  const view=document.getElementById("team-view");
  view.classList.toggle("candide-mode",candide);
  document.getElementById("team-drawer-subtitle").textContent=candide?"Espace Candide":"Espace Équipe";
  document.getElementById("candide-readonly-banner").classList.toggle("hidden",!candide);
  document.getElementById("candide-session-wrapper").classList.toggle("hidden",!candide);
  const scope=document.getElementById("candide-session-select");
  if(candide){
    scope.replaceChildren();
    for(const s of PP.state.sessions||[]){const o=document.createElement("option");o.value=s.id;o.textContent=s.name;o.selected=s.id===session?.id;scope.append(o);}
    scope.disabled=!PP.state.sessions?.length;
  }
  view.querySelectorAll(".page-eyebrow").forEach(e=>e.textContent=candide?"ESPACE CANDIDE":"ESPACE ÉQUIPE");
  const subhead=document.querySelector("#team-tab-paradoxes .page-intro > p:last-child");
  if(subhead)subhead.textContent=candide?"Consultez les crises et décisions de l’équipe sélectionnée.":"Analysez vos crises et transmettez vos décisions.";
  const instructions=document.getElementById("team-crises-instructions");if(instructions)instructions.textContent=candide?"Crises de l’équipe sélectionnée, en lecture seule.":"Cliquez sur une crise ouverte pour la sélectionner dans le formulaire.";
  const own=PP.state.mode==="live" && PP.state.profile?.role==="team";
  const teams=(PP.state.teams||[]).filter(t=>!own||t.id===PP.state.profile.team_id);
  if(own)PP.state.selectedTeamId=PP.state.profile.team_id;
  if(own&&!teams.length){PP.restrictCurrentAccess();return;}

  if (!teams.some(t=>t.id===PP.state.selectedTeamId)) PP.state.selectedTeamId=teams[0]?.id||null;
  document.getElementById("team-empty-banner").classList.toggle("hidden",!candide||teams.length>0);
  view.querySelectorAll(".tab-panel").forEach(e=>e.classList.toggle("no-team-data",candide&&!teams.length));

  const team = teams.find((t) => t.id === PP.state.selectedTeamId) || teams[0];
  PP.scenarioProjectionRefresh?.();
  PP.genericEngineRefresh?.("team");
  PP.vigie?.onTeamRender();

  // Topbar infos
  const sub = document.getElementById("team-session-subtitle");
  if (sub) sub.textContent = session?.name || "Aucune promotion";

  const switcher = document.getElementById("team-switcher-select");
  if (switcher) {
    switcher.innerHTML = teams
      .map((t) => `<option value="${t.id}" ${team && t.id === team.id ? "selected" : ""}>${PP.escapeHtml(t.name)}</option>`)
      .join("");
    // Si utilisateur étudiant lié à une équipe précise, verrouiller le sélecteur
    const isLockedToOwnTeam = PP.state.profile && PP.state.profile.role === "team" && PP.state.profile.team_id;
    switcher.disabled = Boolean(isLockedToOwnTeam);
  }

  const phase = session ? Number(session.current_phase || 1) : 1;
  document.getElementById("team-phase-badge").textContent = String(phase);

  const statusPill = document.getElementById("team-session-status-pill");
  if (statusPill && session) {
    const map = {
      draft: { cls: "paused", txt: "● En attente" },
      pending: { cls: "paused", txt: "● En attente" },
      running: { cls: "running", txt: "● En cours" },
      paused: { cls: "paused", txt: "● En pause" },
      finished: { cls: "paused", txt: "● Terminée" }
    };
    const st = map[session.status] || map.running;
    statusPill.className = `status-pill ${st.cls}`;
    statusPill.textContent = st.txt;
  }

  // Bandeau Verrouillage
  const lockState = PP.isTeamSubmissionLocked();
  const lockBanner = document.getElementById("team-lock-banner");
  const submitArbBtn = document.getElementById("btn-submit-arbitrage");
  if (lockBanner) {
    lockBanner.classList.toggle("hidden", !lockState.locked);
    document.getElementById("team-lock-message").textContent = lockState.reason;
  }
  if (submitArbBtn) {
    submitArbBtn.disabled = lockState.locked;
  }

  if (!team) { PP.notificationOnRender?.(); PP.messagesEnsureSync?.(); return; }

  // Carte Hero & Badge Santé Corrigé
  document.getElementById("team-hero-name").textContent = team.name;
  document.getElementById("team-hero-meta").textContent = `Budget initial : ${PP.formatMoney(team.budget_initial)} • Phase ${phase} sur 4`;

  const health = PP.getTeamHealth(team);
  const heroBadge = document.getElementById("team-hero-status-badge");
  heroBadge.className = `health-badge ${health.level}`;
  heroBadge.textContent = health.label;

  // Jauges
  const bInit = Number(team.budget_initial || 100000);
  const bCurr = Number(team.budget_current ?? bInit);
  const bPct = Math.max(0, Math.min(100, Math.round((bCurr / bInit) * 100)));
  const bDiff = bCurr - bInit;

  document.getElementById("team-budget-val").textContent = PP.formatMoney(bCurr);
  document.getElementById("team-budget-init-txt").textContent = `Initial : ${PP.formatMoney(bInit)}`;
  document.getElementById("team-budget-pct-txt").textContent = `${bPct} % restant`;
  document.getElementById("team-budget-bar").style.width = `${bPct}%`;
  document.getElementById("team-budget-diff-txt").textContent = `Écart vs initial : ${bDiff >= 0 ? "+" : ""}${PP.formatMoney(bDiff)}`;

  const carbon = Number(team.carbon_score ?? 0);
  const cStatus = document.getElementById("team-carbon-status-txt");
  const cBar = document.getElementById("team-carbon-bar");
  document.getElementById("team-carbon-val").textContent = carbon.toFixed(1);
  cBar.style.width = `${Math.max(0, Math.min(100, carbon))}%`;
  if (carbon > 40) {
    cStatus.textContent = "Vigilance (> 40 tCO₂)";
    cStatus.className = carbon > 75 ? "accent-red" : "accent-amber";
    cBar.className = `progress-fill ${carbon > 75 ? "red" : "amber"}`;
  } else {
    cStatus.textContent = "Sous le seuil (≤ 40 tCO₂)";
    cStatus.className = "accent-green";
    cBar.className = "progress-fill green";
  }

  const cannib = Number(team.cannibalization_rate ?? 0);
  const caStatus = document.getElementById("team-cannib-status-txt");
  document.getElementById("team-cannib-val").textContent = cannib.toFixed(1);
  document.getElementById("team-cannib-bar").style.width = `${Math.max(0, Math.min(100, cannib * 4))}%`;
  if (cannib > 10) {
    caStatus.textContent = "Érosion élevée (> 10 %)";
    caStatus.className = "accent-amber";
  } else {
    caStatus.textContent = "Maîtrisé";
    caStatus.className = "accent-green";
  }

  // Feuille de route de la phase
  PP.renderTeamRoadmap(phase, team.id);

  // Paradoxes & Arbitrages de l'équipe
  const teamParadoxes = (PP.state.paradoxes || []).filter((p) => p.team_id === team.id);
  const openParadoxes = teamParadoxes.filter((p) => p.status === "open");

  const openBadge = document.getElementById("team-open-paradox-badge");
  openBadge.textContent = String(openParadoxes.length);
  openBadge.classList.toggle("hidden", openParadoxes.length === 0);
  document.getElementById("team-active-crises-pill").textContent = `${openParadoxes.length} actif(s)`;

  PP.renderTeamParadoxes(teamParadoxes);
  PP.syncTeamParadoxSelect(openParadoxes);

  // Observations / Arbitrages / Feedbacks GM pour cette équipe
  const teamObs = (PP.state.observations || []).filter(
    (o) => !String(o.content || "").startsWith("[SYS_CONFIG]") && (o.team_id === team.id || (o.team_id === null && String(o.content || "").startsWith("[ANNONCE]")))
  );
  PP.renderTeamArbitragesAndFeedback(teamObs, team.id);
  PP.renderTeamFeed(PP.dedupeIAObservations(teamObs));
  PP.notificationOnRender?.();
  PP.messagesEnsureSync?.();
};

PP.renderTeamRoadmap = function (phase, teamId) {
  const data = PP.ROADMAPS[phase] || PP.ROADMAPS[1];
  document.getElementById("team-roadmap-title").textContent = data.title;
  document.getElementById("team-roadmap-subtitle").textContent = PP.isCandide?.() ? data.subtitle.split(" — ")[0]+" — Consultation des jalons" : data.subtitle;

  const dots = document.querySelectorAll("#team-roadmap-dots .p-dot");
  dots.forEach((d, i) => d.classList.toggle("active", i < phase));

  const grid = document.getElementById("team-roadmap-cards");
  grid.innerHTML = data.steps.map((step) => {
    const key = `${teamId}_${step.id}`;
    const isDone = Boolean(PP.state.roadmapDone[key]);
    return `
      <div class="roadmap-step ${isDone && !PP.isCandide?.() ? "done" : ""}" ${PP.isCandide?.() ? "" : `onclick="PP.toggleRoadmapStep('${key}')"`}>
        <div class="roadmap-step-top">
          <span>${PP.escapeHtml(step.title)}</span>
          <span>${PP.isCandide?.() ? "Objectif" : isDone ? "✓ Fait" : "○ À faire"}</span>
        </div>
        <p class="muted-text" style="font-size:0.82rem;">${PP.escapeHtml(step.desc)}</p>
      </div>
    `;
  }).join("");
};

PP.toggleRoadmapStep = function (key) {
  if(PP.isCandide?.())return;
  PP.state.roadmapDone[key] = !PP.state.roadmapDone[key];
  localStorage.setItem("pp_roadmap_done", JSON.stringify(PP.state.roadmapDone));
  PP.renderTeam();
};

PP.renderTeamParadoxes = function (teamParadoxes) {
  const list = document.getElementById("team-paradoxes-list");
  if (!list) return;

  if (teamParadoxes.length === 0) {
    list.innerHTML = `<p class="muted-text">Aucune crise active pour votre équipe actuellement.</p>`;
    return;
  }

  list.innerHTML = teamParadoxes.map((p, idx) => {
    const isOpen = p.status === "open", canSelect=isOpen&&!PP.isCandide?.();
    const isSelected = PP.state.teamFormDraft.paradoxId === p.id;
    return `
      <div class="item-card ${isOpen ? "paradox-open" : "paradox-resolved"} ${canSelect ? "clickable" : ""} ${isSelected && canSelect ? "selected-crisis" : ""}"
           ${canSelect ? `onclick="PP.selectCrisisForArbitrage('${p.id}')"` : ""}>
        <div class="item-top-row">
          <span class="accent-amber" style="font-weight:700;">Paradoxe #${idx + 1}</span>
          <span class="pill-counter ${isOpen ? "amber" : ""}">${isOpen ? "Urgence • Ouvert" : "✓ Résolu"}</span>
        </div>
        <div class="item-title">${PP.escapeHtml(p.title)}</div>
        <div class="item-body">${PP.escapeHtml(p.description)}</div>
        ${canSelect ? `<div style="margin-top:8px; font-size:0.78rem; font-weight:700; color:#d97706;">Cliquer pour arbitrer cette crise →</div>` : ""}
      </div>
    `;
  }).join("");
};

PP.syncTeamParadoxSelect = function (openParadoxes) {
  const select = document.getElementById("arb-paradox-select");
  if (!select) return;

  // Ne reconstruire les options que si elles ont changé pour ne jamais casser la sélection en cours
  const signature = openParadoxes.map((p) => p.id + ":" + p.title).join("|");
  if (select.dataset.sig !== signature) {
    select.innerHTML = `<option value="">Décision de pilotage libre</option>` +
      openParadoxes.map((p) => `<option value="${p.id}">${PP.escapeHtml(p.title)}</option>`).join("");
    select.dataset.sig = signature;
  }
  if (PP.state.teamFormDraft.paradoxId && openParadoxes.some((p) => p.id === PP.state.teamFormDraft.paradoxId)) {
    select.value = PP.state.teamFormDraft.paradoxId;
  }
};

PP.selectCrisisForArbitrage = function (paradoxId) {
  if(PP.isCandide?.())return;
  PP.state.teamFormDraft.paradoxId = paradoxId;
  const select = document.getElementById("arb-paradox-select");
  if (select) select.value = paradoxId;
  PP.renderTeam();
  document.getElementById("arb-title-input").focus();
};

PP.renderTeamArbitragesAndFeedback = function (teamObs, teamId) {
  const myArbs = teamObs.filter((o) => o.team_id === teamId && String(o.content || "").startsWith("[ARBITRAGE"));
  const myFeedbacks = teamObs.filter((o) => o.team_id === teamId && String(o.content || "").startsWith("[FEEDBACK GM"));

  // Encart Dernier Retour GM sur le Tableau de bord
  const highlightCard = document.getElementById("team-latest-feedback-card");
  if (myFeedbacks.length > 0) {
    const latest = myFeedbacks[0];
    const isVal = String(latest.content).includes("VALIDÉ");
    highlightCard.classList.remove("hidden");
    document.getElementById("team-latest-feedback-label").textContent =
      `${isVal ? "DERNIER RETOUR GM • VALIDÉ" : "DERNIER RETOUR GM • COMPLÉMENT DEMANDÉ"} • ${PP.formatTime(latest.created_at)}`;
    document.getElementById("team-latest-feedback-title").textContent = isVal ? "Arbitrage accepté" : "Précision demandée par le Maître du Jeu";
    document.getElementById("team-latest-feedback-body").textContent = latest.content.replace(/^\[FEEDBACK GM[^\]]*\]\s*/, "").replace(/\s*\(Réf:[^)]+\)/, "");
  } else {
    highlightCard.classList.add("hidden");
  }

  // Historique des arbitrages transmis
  document.getElementById("team-submitted-count").textContent = String(myArbs.length);
  const histContainer = document.getElementById("team-arbitrages-history");
  if (myArbs.length === 0) {
    histContainer.innerHTML = `<p class="muted-text">Aucun arbitrage transmis pour cette équipe.</p>`;
    return;
  }

  histContainer.innerHTML = myArbs.map((arb) => {
    const replies = myFeedbacks.filter(fb=>PP.feedbackMatches(fb,arb));
    const isValidated = replies.some(PP.feedbackValidated);
    const needsComplement = !isValidated && replies.length > 0;

    let badgeHtml = `<span class="pill-counter">⏳ En attente de revue</span>`;
    if (isValidated) badgeHtml = `<span class="tag-pill green">✓ Validé par le GM</span>`;
    else if (needsComplement) badgeHtml = `<span class="pill-counter amber">↩ Complément demandé</span>`;

    return `
      <div class="item-card arb-card">
        <div class="item-top-row">
          ${badgeHtml}
          <span class="muted-text">${PP.formatTime(arb.created_at)}</span>
        </div>
        <div class="item-body" style="color:var(--text-main);">${PP.escapeHtml(arb.content)}</div>
        ${replies.map((r) => {
          const cleanMsg = r.content.replace(/^\[FEEDBACK GM[^\]]*\]\s*/, "").replace(/\s*\(Réf:[^)]+\)/, "");
          return `
            <div class="gm-reply-box ${String(r.content).includes("VALIDÉ") ? "validated" : ""}">
              <strong>Message du Maître du Jeu (${PP.formatTime(r.created_at)}) :</strong><br/>
              ${PP.escapeHtml(cleanMsg)}
              ${needsComplement&&!PP.isCandide?.() ? `
                <div style="margin-top:8px;">
                  <button type="button" class="btn btn-warning btn-sm" onclick="PP.prefillComplement('${arb.id}')">
                    ↩ Compléter cet arbitrage
                  </button>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }).join("");
};

PP.prefillComplement = function (arbId) {
  if(PP.isCandide?.())return;
  const arb = PP.state.observations.find((o) => o.id === arbId);
  if (!arb) return;
  const matchCrise = String(arb.content || "").match(/\(Crise\s*:\s*([^)]+)\)/i);
  if (matchCrise && matchCrise[1]) {
    const pMatch = PP.state.paradoxes.find(
      (p) => p.team_id === PP.state.selectedTeamId && p.status === "open" && p.title.toLowerCase() === matchCrise[1].trim().toLowerCase()
    );
    if (pMatch) {
      PP.state.teamFormDraft.paradoxId = pMatch.id;
      document.getElementById("arb-paradox-select").value = pMatch.id;
    }
  }
  const titleInput = document.getElementById("arb-title-input");
  titleInput.value = "Complément chiffré";
  PP.state.teamFormDraft.title = titleInput.value;
  PP.vigie?.clearResult();
  document.getElementById("arb-justification-input").focus();
};

PP.renderTeamFeed = function (teamObs) {
  const feed = document.getElementById("team-activity-feed");
  const count = document.getElementById("team-feed-count");
  if (count) count.textContent = `${teamObs.length} événement(s)`;
  if (!feed) return;

  if (teamObs.length === 0) {
    feed.innerHTML = `<p class="muted-text">Aucun événement enregistré pour le moment.</p>`;
    return;
  }

  feed.innerHTML = teamObs.map((o) => `
    <div class="item-card">
      <div class="item-top-row">
        <span class="pill-counter">${o.team_id ? "Équipe" : "Annonce Session"}</span>
        <span class="muted-text">${PP.formatTime(o.created_at)}</span>
      </div>
      <div class="item-body" style="color:var(--text-main);">${PP.escapeHtml(o.content)}</div>
    </div>
  `).join("");
};

PP.bindTeamEvents = function () {
  PP.vigie?.bind();
  // Onglets Équipe
  document.querySelectorAll("#team-nav-tabs .nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#team-nav-tabs .nav-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("#team-view .tab-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      const target = document.getElementById(btn.dataset.tab);
      if (target) target.classList.remove("hidden");
    });
  });

  // Bouton "Voir l'arbitrage" depuis le bandeau feedback
  document.getElementById("btn-goto-arbitrages").addEventListener("click", () => {
    const tabBtn = document.querySelector('#team-nav-tabs .nav-tab[data-tab="team-tab-paradoxes"]');
    if (tabBtn) tabBtn.click();
  });

  // Retour Console GM (si en mode aperçu)
  document.getElementById("btn-back-to-gm").addEventListener("click", () => {
    if(PP.state.mode!=="demo-gm" && !(PP.state.mode==="live" && PP.state.profile?.role==="gm"))return;
    document.getElementById("team-view").classList.add("hidden");
    document.getElementById("gm-view").classList.remove("hidden");
    PP.renderGM();
  });

  // Changement d'équipe (aperçu GM ou multi-équipes démo)
  document.getElementById("team-switcher-select").addEventListener("change", (e) => {
    PP.state.selectedTeamId = e.target.value;
    PP.state.teamFormDraft.paradoxId = "";
    PP.renderTeam();
  });

  // Sauvegarde brouillon formulaire pour éviter tout reset pendant le polling
  document.getElementById("arb-paradox-select").addEventListener("change", (e) => {
    PP.state.teamFormDraft.paradoxId = e.target.value;
    PP.renderTeam();
  });
  document.getElementById("arb-posture-select").addEventListener("change", (e) => {
    PP.state.teamFormDraft.posture = e.target.value;
  });
  document.getElementById("arb-title-input").addEventListener("input", (e) => {
    PP.state.teamFormDraft.title = e.target.value;
  });
  document.getElementById("arb-justification-input").addEventListener("input", (e) => {
    PP.state.teamFormDraft.justification = e.target.value;
  });

  // Soumission Arbitrage Stratégique
  document.getElementById("team-arbitrage-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const lock = PP.isTeamSubmissionLocked();
    if (lock.locked) {
      PP.showToast(lock.reason, "error");
      return;
    }

    const team = PP.state.teams.find((t) => t.id === PP.state.selectedTeamId);
    const session = PP.state.activeSession;
    if (!team || !session) return;

    const paradoxId = document.getElementById("arb-paradox-select").value;
    const posture = document.getElementById("arb-posture-select").value;
    const title = document.getElementById("arb-title-input").value.trim();
    const justification = document.getElementById("arb-justification-input").value.trim();
    if (!title || !justification) return;

    const paradox = PP.state.paradoxes.find((p) => p.id === paradoxId);
    const crisisSuffix = paradox ? ` (Crise : ${paradox.title})` : "";
    const formattedContent = `[ARBITRAGE • ${posture}] ${title} — ${justification}${crisisSuffix}`;

    if(PP.arbitrageSubmitBusy)return;
    const mode=PP.state.mode,route=PP.authRouteVersion;
    const current=()=>PP.state.mode===mode&&PP.authRouteVersion===route&&PP.state.activeSession?.id===session.id&&PP.state.selectedTeamId===team.id;
    const signature=JSON.stringify([session.id,team.id,formattedContent]);
    if(PP.arbitrageSubmitRequest?.signature!==signature)PP.arbitrageSubmitRequest={signature,id:crypto.randomUUID()};
    const id=PP.arbitrageSubmitRequest.id;
    const button=document.getElementById("btn-submit-arbitrage");
    PP.arbitrageSubmitBusy=true;if(button)button.disabled=true;
    try{
      if(mode==="live"){
        const row={id,session_id:session.id,team_id:team.id,author_id:PP.state.user?.id,category:"note",content:formattedContent};
        const {error}=await PP.state.supabase.from("observations").insert(row);
        if(error){
          // A lost response can be replayed safely using the same primary key.
          const {data:existing,error:readError}=await PP.state.supabase.from("observations").select("id,session_id,team_id,author_id,content").eq("id",id).maybeSingle();
          if(readError||!existing||Object.keys({id,session_id:row.session_id,team_id:row.team_id,author_id:row.author_id,content:row.content}).some(k=>existing[k]!==row[k]))throw Error(error.message);
        }
      }else{
        PP.state.observations.unshift({id,session_id:session.id,team_id:team.id,category:"note",content:formattedContent,created_at:new Date().toISOString()});
      }
      if(!current())return;
      PP.arbitrageSubmitRequest=null;
      // Preserve text typed while the network request was pending.
      if(document.getElementById("arb-title-input").value.trim()===title){document.getElementById("arb-title-input").value="";PP.state.teamFormDraft.title="";}
      if(document.getElementById("arb-justification-input").value.trim()===justification){document.getElementById("arb-justification-input").value="";PP.state.teamFormDraft.justification="";}
      PP.showToast("Arbitrage transmis au Maître du Jeu !","success");
      if(mode==="live"){try{await PP.refreshAllData();}catch{if(current())PP.showToast("Arbitrage enregistré, actualisation momentanément indisponible.","info");}}
      else PP.renderTeam();
    }catch(error){if(current())PP.showToast("Envoi non confirmé : "+error.message+" — réessayez.","error");}
    finally{PP.arbitrageSubmitBusy=false;if(current()&&button)button.disabled=PP.isTeamSubmissionLocked().locked;}

  });
};
