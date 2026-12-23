// Run from the repository root: node tests/regressions.cjs
// Uses a simulated DOM and Supabase client; no network or data writes.
const fs = require("node:fs");
const path = require("node:path");
async function run(sources) {
  function assert(ok, message) { if (!ok) throw new Error(message); }
  function deferred() { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; }
  function harness(sb) {
    const elements = new Map(), callbacks = {};
    const document = {
      getElementById(id) {
        if (!elements.has(id)) {
          const classes = new Set(id === "gm-view" || id === "team-view" ? ["hidden"] : []);
          elements.set(id, { classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x), toggle: (x, on) => on ? classes.add(x) : classes.delete(x) }, addEventListener: (event, cb) => { callbacks[id + ":" + event] = cb; }, textContent: "" });
        }
        return elements.get(id);
      },
      querySelectorAll: () => [], addEventListener: (event, cb) => { callbacks[event] = cb; }
    };
    const PP = { state: { mode: "login", supabase: sb, timerSeconds: 0, activeSession: { id: "s1" }, teams: [], observations: [] } };
    for (const source of sources) new Function("PP", "window", "document", source)(PP, { PP }, document);
    const no = () => {};
    Object.assign(PP, { initSupabase: () => sb, startLocalTimerLoop: no, bindStudioEvents: no, bindGMEvents: no, bindTeamEvents: no, renderGM: no, renderTeam: no, showToast: no, formatMoney: x => String(x), loadDemoData: () => { PP.state.activeSession = { id: "demo" }; PP.state.observations = []; } });
    return { PP, callbacks, document };
  }
  const tests = [];
  {
    const gate = deferred(), h = harness({ auth: { getSession: () => gate.promise } });
    let calls = 0;
    h.PP.routeUserToRoleView = async () => { calls++; };
    const boot = h.callbacks.DOMContentLoaded();
    h.callbacks["btn-demo-team:click"]();
    gate.resolve({ data: { session: { user: { id: "gm" } } } });
    await boot;
    assert(calls === 0 && h.PP.state.mode === "demo-team", "Late cached session must not override demo");
    tests.push("Delayed cached session ignored");
  }
  {
    const gate = deferred();
    const h = harness({ from: () => ({ select: () => ({ eq: () => ({ single: () => gate.promise }) }) }) });
    let sync = 0;
    h.PP.startRealtimeAndPolling = () => { sync++; };
    const route = h.PP.routeUserToRoleView({ id: "gm" });
    h.PP.enterDemoMode("team");
    gate.resolve({ data: { role: "gm" } });
    await route;
    assert(h.PP.state.mode === "demo-team" && h.PP.state.activeSession.id === "demo" && sync === 0, "In-flight profile must not replace demo");
    tests.push("In-flight auth route invalidated");
  }
  {
    const h = harness({ from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { role: "gm" } }) }) }) }) });
    let sync = 0;
    h.PP.refreshAllData = async () => {};
    h.PP.startRealtimeAndPolling = () => { sync++; };
    await h.PP.routeUserToRoleView({ id: "gm" });
    assert(h.PP.state.mode === "live" && sync === 1 && !h.document.getElementById("gm-view").classList.contains("hidden"), "Normal GM login must still work");
    tests.push("Normal GM login works");
  }
  {
    const gate = deferred();
    const h = harness({ from: () => ({ select: () => ({ order: () => gate.promise }) }) });
    h.PP.state.mode = "live";
    const pending = h.PP.refreshAllData();
    h.PP.enterDemoMode("team");
    gate.resolve({ data: [{ id: "live" }] });
    await pending;
    assert(h.PP.state.activeSession.id === "demo", "Stale live refresh must not overwrite demo");
    tests.push("In-flight data refresh isolated");
  }
  {
    const gate = deferred(), rows = [];
    const sb = { from: () => ({ select: () => ({ eq: () => gate.promise }), insert: async (newRows) => { rows.push(...newRows); return {}; } }) };
    const { PP } = harness(sb);
    PP.state.mode = "live";
    PP.state.teams = [{ id: "a", name: "Équipe Alpha", budget_current: 100000, carbon_score: 30, cannibalization_rate: 12 }];
    PP.refreshAllData = async () => {};
    const p1 = PP.runIADiagnostic(), p2 = PP.runIADiagnostic();
    gate.resolve({ data: [] });
    await Promise.all([p1, p2]);
    assert(rows.length === 1 && !PP.diagnosticInProgress, "Simultaneous diagnostics must insert one alert");
    tests.push("Double-click produces one alert");
  }
  {
    const old = { id: "1", session_id: "s1", team_id: "a", category: "ia_alert", content: "Alerte IA [Cannibalisation] : Équipe Alpha atteint 12 % (> 10 %)." };
    const same = { ...old, id: "2", content: old.content.replace("12 %", "12.0 %") };
    const note = { ...old, category: "gm_note", content: "Note pédagogique" };
    const { PP } = harness({ from: () => ({ select: () => ({ eq: async () => ({ data: [old] }) }), insert: async () => { throw Error("Duplicate inserted"); } }) });
    PP.state.mode = "live";
    PP.state.teams = [{ id: "a", name: "Équipe Alpha", budget_current: 100000, carbon_score: 30, cannibalization_rate: 12 }];
    let inserted = false;
    PP.state.supabase.from = () => ({ select: () => ({ eq: async () => ({ data: [old] }) }), insert: async () => { inserted = true; return {}; } });
    await PP.runIADiagnostic();
    assert(!inserted, "Existing remote legacy alert must prevent another insert");
    assert(PP.dedupeIAObservations([old, same, note, note, { ...old, team_id: "b" }]).length === 4, "Deduplicate IA display only within same team/session, preserve notes");
    tests.push("Fresh database read and legacy numeric format deduplicate");
  }
  return tests;
}
run(["app.js","gm.js","equipe.js"].map(file => fs.readFileSync(path.join(__dirname, "../js", file), "utf8"))).then(tests => { for (const test of tests) console.log("PASS:", test); }).catch(error => { console.error(error); process.exitCode = 1; });
