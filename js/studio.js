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
  PP.scenarioStudioRefresh?.();
  PP.renderStudioSessions();
  PP.renderStudioCards();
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
          <span class="muted-text">${PP.escapeHtml(({draft:"En attente",running:"En cours",paused:"En pause",finished:"Terminée"})[s.status] || "Statut inconnu")}</span>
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

PP.demoSessionStore = new Map();
PP.saveDemoSession = function () {
  const session=PP.state.activeSession;if(!session)return;
  PP.demoSessionStore.set(session.id,{teams:PP.state.teams,paradoxes:PP.state.paradoxes,observations:PP.state.observations,timerSeconds:PP.state.timerSeconds,timerRunning:PP.state.timerRunning});
};
PP.switchActiveSession = async function (sessionId) {
  const found=PP.state.sessions.find(s=>s.id===sessionId);if(!found)return;
  if(PP.state.activeSession?.id===sessionId)return;
  PP.notificationReset?.();
  PP.adminClearCredentials?.();
  if(PP.state.mode!=="live"){
    PP.saveDemoSession();PP.state.activeSession=found;
    const stored=PP.demoSessionStore.get(sessionId)||{teams:[],paradoxes:[],observations:[],timerSeconds:900,timerRunning:false};
    Object.assign(PP.state,stored);PP.timerTick?.();PP.state.selectedTeamId=PP.state.teams[0]?.id||null;PP.updateTimerUI();if(PP.isCandide?.())PP.renderTeam();else PP.renderGM();
  }else{
    PP.state.activeSession=found;PP.state.timerSeconds=900;PP.state.timerRunning=false;PP.updateTimerUI();PP.state.teams=[];PP.state.paradoxes=[];PP.state.observations=[];await PP.refreshAllData();
  }
  if(!document.getElementById("gm-tab-admin")?.classList.contains("hidden"))await PP.adminLoad?.();
  PP.showToast(`Session sélectionnée : ${found.name}`,"success");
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

  const createSessionForm=document.getElementById("studio-create-session-form");
  if(createSessionForm)createSessionForm.addEventListener("submit",async e=>{
    e.preventDefault();if(!PP.adminIsGM()||PP.adminState.busy)return;
    const name=document.getElementById("studio-session-name").value.trim();
    const budget=Number(document.getElementById("studio-initial-budget").value);
    const count=Number(document.getElementById("studio-auto-teams").value);
    if(!name||name.length>160||!Number.isFinite(budget)||budget<10000||budget>1e8||!Number.isInteger(count)||count<1||count>12){PP.showToast("Paramètres de promotion invalides","error");return;}
    const btn=createSessionForm.querySelector('button[type="submit"]');btn.disabled=true;const route=PP.authRouteVersion;
    try{
      PP.adminClearCredentials();
      if(PP.state.mode==="live"){
        const {data:sessionId,error}=await PP.state.supabase.rpc("pp_create_promotion",{p_name:name,p_budget:budget,p_count:count});
        if(error||!sessionId)throw Error("Création de la promotion impossible. Vérifiez le serveur.");
        if(route!==PP.authRouteVersion)return;
        PP.state.activeSession={id:sessionId};PP.state.teams=[];PP.state.paradoxes=[];PP.state.observations=[];await PP.refreshAllData();
      }else{
        PP.saveDemoSession();const newId="demo-session-"+Date.now();const labels=["Alpha","Bêta","Gamma","Delta","Epsilon","Zêta"];
        const session={id:newId,name,status:"draft",current_phase:1,timer_ends_at:null};PP.state.sessions.unshift(session);PP.state.activeSession=session;
        PP.state.teams=Array.from({length:count},(_,i)=>({id:`demo-team-${newId}-${i}`,session_id:newId,name:`Équipe ${labels[i]||i+1}`,budget_initial:budget,budget_current:budget,carbon_score:30,cannibalization_rate:5}));
        PP.state.paradoxes=[];PP.state.observations=[];PP.state.timerSeconds=900;PP.state.timerRunning=false;PP.state.selectedTeamId=PP.state.teams[0].id;PP.updateTimerUI();PP.renderGM();
      }
      if(route===PP.authRouteVersion){createSessionForm.reset();await PP.adminLoad();PP.showToast(`Promotion « ${name} » créée en attente. Générer les comptes avant lancement.`,"success");}
    }catch(error){PP.showToast(error.message,"error");}finally{btn.disabled=false;}
  });
};
