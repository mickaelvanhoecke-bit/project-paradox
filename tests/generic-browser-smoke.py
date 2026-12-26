from pathlib import Path
from playwright.sync_api import sync_playwright
import json
import os
import tempfile
app=Path(__file__).resolve().parents[1]
exe=os.environ.get('CHROMIUM_EXECUTABLE')
if not exe: raise SystemExit('CHROMIUM_EXECUTABLE requis (navigateur local)')
out=Path(os.environ.get('GENERIC_BROWSER_OUTPUT',tempfile.mkdtemp(prefix='generic-browser-')))
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=str(exe),headless=True,args=['--no-sandbox','--disable-gpu','--allow-file-access-from-files','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.route('http**',lambda route: route.fulfill(status=200,content_type='application/javascript',body='window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})}') if 'supabase-js' in route.request.url else route.abort())
    page.goto((app/'index.html').as_uri(),wait_until='domcontentloaded')
    page.wait_for_function('window.PP && PP.enterDemoMode && PP.genericVigie')
    page.evaluate("""() => {
      PP.enterDemoMode('gm');
      const team=PP.state.teams[0]; const team2=PP.state.teams[1];
      PP.state.activeSession={...PP.state.activeSession,id:'generic-test',status:'draft'};
      PP.state.sessions=[PP.state.activeSession]; PP.state.teams=[{...team,id:'alpha',session_id:'generic-test',name:'Équipe Alpha'},{...team2,id:'beta',session_id:'generic-test',name:'Équipe Beta'}];
      const snap={projection:{title:'Projet fictif : atelier',phases:[{id:'p0',title:'Cadrer',durationMinutes:20},{id:'p1',title:'Livrer',durationMinutes:30}],objectives:['Réduire les coûts'],constraints:['Respect des délais'],indicators:[{id:'cash',title:'Budget',unit:'€'},{id:'delay',title:'Délai',unit:'j'}]},runtime:{session_id:'generic-test',phase_index:1,status:'running',revision:1,timer_ends_at:null,timer_remaining_seconds:null},values:[{session_id:'generic-test',team_id:'alpha',indicator_id:'cash',value:75,threshold_state:'unmet'},{session_id:'generic-test',team_id:'alpha',indicator_id:'delay',value:2,threshold_state:'met'},{session_id:'generic-test',team_id:'beta',indicator_id:'cash',value:100,threshold_state:'met'}],events:[{session_id:'generic-test',phase_index:1,event_id:'first',title:'Fournisseur',description:'Retard annoncé'}],decisions:[]};
      window.synthetic=snap;
      window.calls=[];
      const api={rpc:async(name,a)=>{calls.push([name,a]);const s=snap;if(name==='pp_generic_snapshot')return {data:JSON.parse(JSON.stringify(s))};if(name==='pp_generic_timer'){if(a.p_action==='start'){s.runtime.timer_ends_at=new Date(Date.now()+a.p_duration*1000).toISOString();s.runtime.timer_remaining_seconds=null}else if(a.p_action==='pause'){s.runtime.timer_ends_at=null;s.runtime.timer_remaining_seconds=57}s.runtime.revision++;return {data:{revision:s.runtime.revision}}}if(name==='pp_generic_submit_decision'){s.decisions.push({id:a.p_request,session_id:'generic-test',team_id:'alpha',phase_index:1,event_id:a.p_event,decision_text:a.p_text,status:'pending',submitted_at:new Date().toISOString(),effects:{}});return{data:{id:a.p_request,status:'pending'}}}if(name==='pp_generic_review_decision'){const d=s.decisions.find(x=>x.id===a.p_decision);d.status='accepted';d.effects=a.p_effects;d.feedback=a.p_feedback;d.resolved_at=new Date().toISOString();s.values[0].value+=a.p_effects.cash||0;s.runtime.revision++;return{data:{id:d.id,status:d.status,revision:s.runtime.revision}}}return{data:null}}};
      window.setRole=(role,team)=>{PP.genericEngineClear();PP.authRouteVersion++;PP.state.mode='live';PP.state.user={id:'synthetic-'+role};PP.state.profile={role,active:true,display_name:role,team_id:team};PP.state.selectedTeamId=team;PP.state.supabase=api;document.getElementById('gm-view').classList.toggle('hidden',role!=='gm');document.getElementById('team-view').classList.toggle('hidden',role==='gm');role==='gm'?PP.renderGM():PP.renderTeam();};
      setRole('gm',null);
    }""")
    gm=page.locator('#gm-generic-engine')
    gm.get_by_text('Projet fictif : atelier').wait_for()
    assert gm.get_by_label('Durée en minutes').input_value()=='20'
    assert gm.get_by_text('Durée prévue : 20 min (indicative).').is_visible()
    assert page.evaluate('calls.filter(x=>x[0]==="pp_generic_timer").length')==0
    gm.get_by_label('Durée en minutes').fill('1')
    gm.locator('[data-timer-action=start]').click()
    gm.locator('[data-timer-action=pause]').wait_for()
    gm.locator('[data-timer-action=pause]').click()
    gm.get_by_text('00:57 · En pause').wait_for()
    page.evaluate("setRole('team','alpha')")
    team=page.locator('#team-generic-engine')
    team.get_by_text('Projet fictif : atelier').wait_for()
    decision=team.get_by_label('Décision et justification')
    decision.fill('Réduire le périmètre et renégocier le budget pour limiter les coûts et le retard.')
    team.get_by_role('button',name='Examiner mon raisonnement').click()
    team.get_by_text('Réflexion locale terminée.',exact=False).wait_for()
    assert team.get_by_text('point de vigilance actuel.',exact=False).count()>0
    assert page.evaluate('calls.filter(x=>x[0]==="pp_generic_submit_decision").length')==0
    team.get_by_label('Événement lié').select_option('first')
    team.locator('[data-decision-action=submit]').click()
    team.get_by_text('À arbitrer').wait_for()
    page.evaluate("setRole('gm',null)")
    gm.get_by_text('À arbitrer').wait_for()
    assert gm.locator('[data-generic-action=advance]').is_disabled()
    gm.get_by_label('Retour à l’équipe').fill('Retour pédagogique fictif.')
    gm.get_by_label('Impact Budget').fill('5')
    gm.locator('[data-decision-action=accept]').click()
    gm.get_by_text('Acceptée').wait_for()
    assert not gm.locator('[data-generic-action=advance]').is_disabled()
    page.evaluate("synthetic.runtime.phase_index=2;synthetic.runtime.status='finished';synthetic.runtime.timer_ends_at=null;synthetic.runtime.timer_remaining_seconds=null;PP.genericEngineRefresh('gm',true)")
    gm.get_by_role('button',name='Imprimer / PDF — bilan Maître du Jeu').wait_for()
    for width in [320,390,768,1024,1366]:
        page.set_viewport_size({'width':width,'height':900})
        page.wait_for_timeout(150)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+3'),f'overflow {width}'
    page.evaluate('window.print=()=>{}')
    gm.get_by_role('button',name='Imprimer / PDF — bilan Maître du Jeu').click()
    page.emulate_media(media='print')
    page.pdf(path=str(out/'generic-debrief-synthetic.pdf'),format='A4',print_background=True)
    print('PASS Chromium réel hors-ligne : chrono, équipe, Vigie, arbitrage, débrief et largeur 320–1366 ; backend simulé')
    print('page errors:',errors)
    assert not errors,errors
    browser.close()
