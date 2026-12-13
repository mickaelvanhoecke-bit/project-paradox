/* =========================================================
   MODULE STUDIO : SESSIONS, CRISES & DROITS UTILISATEURS (v4.1)
   ========================================================= */
window.PP = window.PP || {};

PP.DEFAULT_CRISIS_CARDS = [
  {
    id: "card-1",
    phase: 1,
    title: "Pénurie critique de composants",
    description: "Rupture sur votre fournisseur asiatique : soit vous acceptez un fret aérien d'urgence (-15 000 €, +6 tCO₂), soit vous assumez un retard de livraison (-4 % de parts de marché)."
  },
  {
    id: "card-2",
    phase: 2,
    title: "Taxe Carbone Européenne renforcée",
    description: "Nouvelle réglementation immédiate : toute équipe au-dessus de 40 tCO₂ subit une pénalité de -12 000 €, sauf si elle engage un plan de décarbonation immédiat (-8 000 €, -7 tCO₂)."
  },
  {
    id: "card-3",
    phase: 2,
    title: "Offensive prix d'un concurrent Low-Cost",
    description: "Un nouvel entrant casse les prix de 20 %. Protégez votre volume en baissant vos tarifs (-14 000 € de marge) ou acceptez une hausse de cannibalisation (+5 %)."
  },
  {
    id: "card-4",
    phase: 3,
    title: "Audit RSE & Controverse fournisseur",
    description: "Un sous-traitant est épinglé dans la presse. Changer de partenaire coûte -10 000 € mais réduit votre empreinte de -4 tCO₂ ; maintenir le contrat dégrade votre image."
  },
  {
    id: "card-5",
    phase: 3,
    title: "Subvention Innovation Verte",
    description: "Un fonds régional propose +15 000 € de dotation aux projets démontrant une baisse immédiate de leur empreinte carbone sous 35 tCO₂."
  }
];

PP.getCrisisCards = function () {
  const saved = localStorage.getItem("pp_crisis_library");
  if (!saved) {
    localStorage.setItem("pp_crisis_library", JSON.stringify(PP.DEFAULT_CRISIS_CARDS));
    return [...PP.DEFAULT_CRISIS_CARDS];
  }
  try {
    return JSON.parse(saved);
  } catch (e) {
    return [...PP.DEFAULT_CRISIS_CARDS];
  }
};

PP.saveCrisisCards = function (cards) {
  localStorage.setItem("pp_crisis_library", JSON.stringify(cards));
};

PP.renderStudio = function () {
  PP.renderStudioSessions();
  PP.renderStudioCards();
  PP.renderStudioTeams();
  PP.renderStudioAccess();
  PP.syncCardPresetDropdown();
};

PP.syncCardPresetDropdown = function () {
  const select = document.getElementById("paradox-card-preset");
  if (!select) return;
  const currentVal = select.value;
  const cards = PP.getCrisisCards();
  select.innerHTML = `<option value="">— Saisie libre sur mesure —</option>` +
    cards.map((c) => `<option value="${PP.escapeHtml(c.id)}">[Phase ${c.phase}] ${PP.escapeHtml(c.title)}</option>`).join("");
  select.value = currentVal;
};

PP.renderStudioSessions = function () {
  const container = document.getElementById("studio-sessions-list");
  if (!container) return;
  const sessions = PP.state.sessions || [];
  if (sessions.length === 0) {
    container.innerHTML = `<p class="muted-text">Aucune session trouvée.</p>`;
    return;
  }

  container.innerHTML = sessions.map((s) => {
    const isActive = PP.state.activeSession && PP.state.activeSession.id === s.id;
    return `
      <div class="item-card ${isActive ? "selected-crisis" : ""}">
        <div class="item-top-row">
          <span class="pill-counter">${isActive ? "● Session active" : "Phase " + (s.current_phase || 1)}</span>
          <span class="muted-text">${PP.escapeHtml(s.status || "running")}</span>
        </div>
        <div class="item-title">${PP.escapeHtml(s.name)}</div>
        <div class="item-actions-row">
          ${!isActive ? `<button type="button" class="btn btn-primary btn-sm" onclick="PP.switchActiveSession('${s.id}')">Activer cette session</button>` : `<span class="accent-green" style="font-size:0.8rem;">✓ Affichée dans le cockpit</span>`}
        </div>
      </div>
    `;
  }).join("");
};

PP.renderStudioCards = function () {
  const container = document.getElementById("studio-cards-list");
  if (!container) return;
  const cards = PP.getCrisisCards();
  if (cards.length === 0) {
    container.innerHTML = `<p class="muted-text">Bibliothèque vide.</p>`;
    return;
  }

  container.innerHTML = cards.map((c) => `
    <div class="item-card paradox-open">
      <div class="item-top-row">
        <span class="pill-counter amber">Phase ${c.phase}</span>
        <button type="button" class="icon-chip" onclick="PP.deleteCrisisCard('${c.id}')" title="Supprimer cette carte">🗑</button>
      </div>
      <div class="item-title">${PP.escapeHtml(c.title)}</div>
      <div class="item-body">${PP.escapeHtml(c.description)}</div>
      <div class="item-actions-row">
        <button type="button" class="btn btn-warning btn-sm" onclick="PP.quickDeployCard('${c.id}', 'ALL')">
          📢 Déployer à toute la promo
        </button>
        <button type="button" class="btn btn-glass btn-sm" onclick="PP.loadCardIntoForm('${c.id}')">
          🎯 Cibler une équipe…
        </button>
      </div>
    </div>
  `).join("");
};

PP.renderStudioTeams = function () {
  const container = document.getElementById("studio-teams-table");
  if (!container) return;
  const teams = PP.state.teams || [];
  if (teams.length === 0) {
    container.innerHTML = `<p class="muted-text">Aucune équipe dans cette session. Cliquez sur « + Ajouter une équipe ».</p>`;
    return;
  }

  container.innerHTML = `
    <div class="teams-grid">
      ${teams.map((t) => {
        const slug = t.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, ".");
        const suggestedEmail = `${slug}@paradox.local`;
        return `
          <div class="item-card">
            <div class="item-top-row">
              <span class="pill-counter">UUID: ${String(t.id).slice(0, 8)}…</span>
              <button type="button" class="btn btn-glass btn-sm" onclick="PP.resetTeamGauges('${t.id}')">↺ Réinitialiser jauges</button>
            </div>
            <div class="item-title">${PP.escapeHtml(t.name)}</div>
            <div class="item-body">
              Budget : <strong>${PP.formatMoney(t.budget_current)}</strong> / ${PP.formatMoney(t.budget_initial)} •
              Carbone : <strong>${Number(t.carbon_score).toFixed(1)} tCO₂</strong> •
              Cannib. : <strong>${Number(t.cannibalization_rate).toFixed(1)} %</strong>
            </div>
            <div class="gm-reply-box" style="margin-top:10px; display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
              <span><strong>Accès suggéré :</strong> <code>${PP.escapeHtml(suggestedEmail)}</code></span>
              <button type="button" class="icon-chip" onclick="navigator.clipboard.writeText('${suggestedEmail}'); PP.showToast('Email copié : ${suggestedEmail}', 'success')">📋 Copier</button>
              <button type="button" class="icon-chip" onclick="PP.prefillAccessForm('${suggestedEmail}', '${t.id}')">🔐 Attribuer</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
};

/* =========================================================
   GESTION DES DROITS & ACCÈS UTILISATEURS (BLOC 4 STUDIO)
   ========================================================= */
PP.prefillAccessForm = function (email, teamId) {
  const emailInput = document.getElementById("access-email");
  const roleSelect = document.getElementById("access-role");
  const teamSelect = document.getElementById("access-team-select");
  if (emailInput) emailInput.value = email;
  if (roleSelect) roleSelect.value = "team";
  if (teamSelect) {
    teamSelect.disabled = false;
    teamSelect.value = teamId || "";
  }
  if (emailInput) emailInput.scrollIntoView({ behavior: "smooth", block: "center" });
  PP.showToast(`Formulaire d'accès pré-rempli pour ${email}`, "info");
};

PP.renderStudioAccess = function () {
  const teamSelect = document.getElementById("access-team-select");
  const list = document.getElementById("studio-access-list");
  const counter = document.getElementById("studio-access-count");
  const teams = PP.state.teams || [];
  const rules = PP.state.accessRules || [];

  if (teamSelect) {
    const prev = teamSelect.value || "";
    teamSelect.innerHTML = `<option value="">— Toutes / Non applicable (GM) —</option>` +
      teams.map((t) => `<option value="${t.id}">${PP.escapeHtml(t.name)}</option>`).join("");
    teamSelect.value = prev;
  }

  if (counter) {
    counter.textContent = `${rules.length} accès`;
  }

  if (!list) return;

  if (rules.length === 0) {
    list.innerHTML = `<p class="muted-text">Aucun accès personnalisé configuré pour cette session. Ajoutez un e-mail ci-dessus pour attribuer un rôle.</p>`;
    return;
  }

  list.innerHTML = rules.map((r) => {
    const team = teams.find((t) => t.id === r.team_id);
    const isGM = r.role === "gm";
    const isActive = r.active !== false;
    return `
      <div class="item-card ${isActive ? "" : "paradox-resolved"}">
        <div class="item-top-row">
          <span class="pill-counter ${isGM ? "" : "amber"}">
            ${isGM ? "🎛 Maître du Jeu" : `🛡 ${PP.escapeHtml(team ? team.name : "Équipe")}`}
          </span>
          <span class="tag-pill ${isActive ? "green" : ""}" style="${isActive ? "" : "background:rgba(239,68,68,0.14); color:#dc2626;"}">
            ${isActive ? "● Actif" : "● Suspendu"}
          </span>
        </div>
        <div class="item-title">${PP.escapeHtml(r.email)}</div>
        <div class="item-actions-row">
          <button type="button" class="btn btn-glass btn-sm" onclick="PP.toggleUserAccessStatus('${PP.escapeHtml(r.email)}', ${!isActive})">
            ${isActive ? "⏸ Suspendre" : "▶ Réactiver"}
          </button>
          <button type="button" class="btn btn-danger-soft btn-sm" onclick="PP.deleteUserAccess('${PP.escapeHtml(r.email)}')">
            🗑 Supprimer
          </button>
        </div>
      </div>
    `;
  }).join("");
};

PP.toggleUserAccessStatus = async function (email, nextActive) {
  if (PP.state.mode === "live") {
    const { error } = await PP.state.supabase
      .from("user_access_rules")
      .update({ active: nextActive })
      .eq("email", email);
    if (error) {
      PP.showToast("Erreur droits : " + error.message, "error");
      return;
    }
    await PP.refreshAllData();
  } else {
    const r = (PP.state.accessRules || []).find((x) => x.email === email);
    if (r) r.active = nextActive;
    PP.renderStudioAccess();
  }
  PP.showToast(nextActive ? `Accès réactivé pour ${email}` : `Accès suspendu pour ${email}`, "info");
};

PP.deleteUserAccess = async function (email) {
  if (PP.state.mode === "live") {
    const { error } = await PP.state.supabase
      .from("user_access_rules")
      .delete()
      .eq("email", email);
    if (error) {
      PP.showToast("Erreur suppression : " + error.message, "error");
      return;
    }
    await PP.refreshAllData();
  } else {
    PP.state.accessRules = (PP.state.accessRules || []).filter((x) => x.email !== email);
    PP.renderStudioAccess();
  }
  PP.showToast(`Accès supprimé pour ${email}`, "info");
};

PP.loadCardIntoForm = function (cardId) {
  const card = PP.getCrisisCards().find((c) => c.id === cardId);
  if (!card) return;
  const tabBtn = document.querySelector('#gm-nav-tabs .nav-tab[data-tab="gm-tab-paradoxes"]');
  if (tabBtn) tabBtn.click();
  document.getElementById("paradox-card-preset").value = card.id;
  document.getElementById("paradox-title").value = card.title;
  document.getElementById("paradox-desc").value = card.description;
  PP.showToast(`Carte « ${card.title} » chargée dans le formulaire`, "info");
};

PP.quickDeployCard = async function (cardId, targetTeamId) {
  const card = PP.getCrisisCards().find((c) => c.id === cardId);
  if (!card) return;
  await PP.deployParadoxToTarget(targetTeamId, card.title, card.description);
};

PP.deleteCrisisCard = function (cardId) {
  const updated = PP.getCrisisCards().filter((c) => c.id !== cardId);
  PP.saveCrisisCards(updated);
  PP.renderStudio();
  PP.showToast("Carte supprimée de la bibliothèque", "info");
};

PP.switchActiveSession = async function (sessionId) {
  const found = PP.state.sessions.find((s) => s.id === sessionId);
  if (!found) return;
  PP.state.activeSession = found;
  await PP.refreshAllData();
  PP.showToast(`Session active : ${found.name}`, "success");
};

PP.resetTeamGauges = async function (teamId) {
  const team = PP.state.teams.find((t) => t.id === teamId);
  if (!team) return;
  const updates = {
    budget_current: team.budget_initial || 100000,
    carbon_score: 30,
    cannibalization_rate: 5
  };
  if (PP.state.mode === "live") {
    const { error } = await PP.state.supabase.from("teams").update(updates).eq("id", teamId);
    if (error) {
      PP.showToast("Erreur : " + error.message, "error");
      return;
    }
    await PP.refreshAllData();
  } else {
    Object.assign(team, updates);
    PP.renderGM();
  }
  PP.showToast(`Jauges de ${team.name} réinitialisées`, "success");
};

PP.bindStudioEvents = function () {
  const presetSelect = document.getElementById("paradox-card-preset");
  if (presetSelect) {
    presetSelect.addEventListener("change", (e) => {
      const card = PP.getCrisisCards().find((c) => c.id === e.target.value);
      if (card) {
        document.getElementById("paradox-title").value = card.title;
        document.getElementById("paradox-desc").value = card.description;
      }
    });
  }

  // Formulaire Droits & Accès Utilisateurs
  const accessRoleSelect = document.getElementById("access-role");
  const accessTeamSelect = document.getElementById("access-team-select");
  if (accessRoleSelect && accessTeamSelect) {
    accessRoleSelect.addEventListener("change", () => {
      const isGM = accessRoleSelect.value === "gm";
      accessTeamSelect.disabled = isGM;
      if (isGM) accessTeamSelect.value = "";
    });
  }

  const addAccessForm = document.getElementById("studio-add-access-form");
  if (addAccessForm) {
    addAccessForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("access-email").value.trim().toLowerCase();
      const role = document.getElementById("access-role").value || "team";
      const teamId = role === "gm" ? null : (document.getElementById("access-team-select").value || null);
      if (!email) return;

      const payload = {
        email,
        role,
        team_id: teamId,
        active: true
      };

      if (PP.state.mode === "live") {
        const { error } = await PP.state.supabase
          .from("user_access_rules")
          .upsert(payload, { onConflict: "email" });
        if (error) {
          PP.showToast("Erreur table user_access_rules : " + error.message, "error");
          return;
        }
        await PP.refreshAllData();
      } else {
        PP.state.accessRules = PP.state.accessRules || [];
        const idx = PP.state.accessRules.findIndex((x) => x.email === email);
        if (idx >= 0) PP.state.accessRules[idx] = payload;
        else PP.state.accessRules.unshift(payload);
        PP.renderStudioAccess();
      }

      addAccessForm.reset();
      if (accessTeamSelect) accessTeamSelect.disabled = false;
      PP.showToast(`Droits enregistrés pour ${email}`, "success");
    });
  }

  const addCardForm = document.getElementById("studio-add-card-form");
  if (addCardForm) {
    addCardForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("card-title").value.trim();
      const phase = Number(document.getElementById("card-phase").value || 1);
      const description = document.getElementById("card-desc").value.trim();
      if (!title || !description) return;

      const cards = PP.getCrisisCards();
      cards.unshift({
        id: "card-" + Date.now(),
        phase,
        title,
        description
      });
      PP.saveCrisisCards(cards);
      addCardForm.reset();
      PP.renderStudio();
      PP.showToast("Nouvelle carte ajoutée à la bibliothèque", "success");
    });
  }

  const resetCardsBtn = document.getElementById("btn-reset-default-cards");
  if (resetCardsBtn) {
    resetCardsBtn.addEventListener("click", () => {
      PP.saveCrisisCards([...PP.DEFAULT_CRISIS_CARDS]);
      PP.renderStudio();
      PP.showToast("Cartes modèles restaurées", "info");
    });
  }

  const createSessionForm = document.getElementById("studio-create-session-form");
  if (createSessionForm) {
    createSessionForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("studio-session-name").value.trim();
      const initialBudget = Number(document.getElementById("studio-initial-budget").value || 100000);
      const autoTeamsCount = Number(document.getElementById("studio-auto-teams").value || 0);
      if (!name) return;

      const teamNames = ["Équipe Alpha", "Équipe Bêta", "Équipe Gamma", "Équipe Delta", "Équipe Epsilon", "Équipe Zêta"];

      if (PP.state.mode === "live") {
        let scenarioId = PP.state.activeSession ? PP.state.activeSession.scenario_id : null;
        if (!scenarioId) {
          const { data: scens } = await PP.state.supabase.from("scenarios").select("id").limit(1);
          if (scens && scens.length > 0) scenarioId = scens[0].id;
        }

        const payload = {
          name,
          status: "running",
          current_phase: 1,
          timer_ends_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
        };
        if (scenarioId) payload.scenario_id = scenarioId;

        const { data: newSess, error } = await PP.state.supabase
          .from("sessions")
          .insert(payload)
          .select()
          .single();

        if (error) {
          PP.showToast("Erreur création session : " + error.message, "error");
          return;
        }

        if (autoTeamsCount > 0 && newSess) {
          const rows = [];
          for (let i = 0; i < autoTeamsCount; i++) {
            rows.push({
              session_id: newSess.id,
              name: teamNames[i] || `Équipe ${i + 1}`,
              budget_initial: initialBudget,
              budget_current: initialBudget,
              carbon_score: 30,
              cannibalization_rate: 5
            });
          }
          await PP.state.supabase.from("teams").insert(rows);
        }

        PP.state.activeSession = newSess;
        createSessionForm.reset();
        await PP.refreshAllData();
        PP.showToast(`Session « ${name} » créée et activée !`, "success");
      } else {
        const newId = "demo-session-" + Date.now();
        const newSess = {
          id: newId,
          name,
          status: "running",
          current_phase: 1,
          timer_ends_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
        };
        PP.state.sessions.unshift(newSess);
        PP.state.activeSession = newSess;
        PP.state.teams = [];
        for (let i = 0; i < autoTeamsCount; i++) {
          PP.state.teams.push({
            id: "demo-team-" + Date.now() + "-" + i,
            session_id: newId,
            name: teamNames[i] || `Équipe ${i + 1}`,
            budget_initial: initialBudget,
            budget_current: initialBudget,
            carbon_score: 30,
            cannibalization_rate: 5
          });
        }
        createSessionForm.reset();
        PP.renderGM();
        PP.showToast(`Session démo « ${name} » créée !`, "success");
      }
    });
  }
};
