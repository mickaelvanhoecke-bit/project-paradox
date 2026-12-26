from pathlib import Path
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
import os,tempfile
app=Path(__file__).resolve().parents[1]
exe=os.environ.get('CHROMIUM_EXECUTABLE')
if not exe: raise SystemExit('CHROMIUM_EXECUTABLE requis (navigateur local)')
out=Path(os.environ.get('EVENT_CARD_BROWSER_OUTPUT',tempfile.mkdtemp(prefix='event-card-browser-')));out.mkdir(exist_ok=True,parents=True)
def pdf(path,lines):
 c=canvas.Canvas(str(path));t=c.beginText(40,790);t.setFont('Helvetica',12)
 for line in lines:t.textLine(line)
 c.drawText(t);c.save()
base=out/'client-fictif.pdf';cards=out/'cartes-fictives.pdf';extra=out/'carte-fictive.pdf'
pdf(base,['Titre : Projet fictif - Atelier','Objectifs : Organiser un chantier','Phases :','Phase 1 : Cadrage','Durée : 30 minutes','Phase 2 : Livraison','Indicateurs :','Budget (EUR) : 1000'])
pdf(cards,['Carte événement 1 : Retard fournisseur','Phase : 1','Le camion est en retard.','Notes du maître du jeu : SECRET_SCORE','Carte événement 2 : Panne','Phase : Livraison','Un outil est indisponible.'])
pdf(extra,['Carte événement 3 : Alerte réseau','Le fournisseur signale une difficulté.'])
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox','--disable-gpu','--allow-file-access-from-files','--disable-dev-shm-usage']);page=browser.new_page(viewport={'width':1366,'height':900},device_scale_factor=1)
 errors=[];network=[];page.on('pageerror',lambda e: errors.append(str(e)));page.on('request',lambda r:network.append(r.url) if r.url.startswith('http') else None)
 page.route('http**',lambda route: route.fulfill(status=200,content_type='application/javascript',body='window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})}') if 'supabase-js' in route.request.url else route.abort())
 page.goto((app/'index.html').as_uri(),wait_until='domcontentloaded');page.locator('#btn-demo-gm').click();page.locator('[data-tab="gm-tab-studio"]').click()
 picker=page.locator('#studio-scenario-pdf');picker.wait_for();picker.set_input_files(str(base));page.get_by_text('Document importé. Relisez tous les champs avant approbation.').wait_for();assert page.locator('[data-path="phases.0.durationMinutes"]').input_value()=='30';page.get_by_role('button',name='Approuver le brouillon local').click()
 page.locator('#studio-event-pdfs').set_input_files([str(cards),str(extra)]);page.get_by_text('3 carte(s) proposée(s) depuis 2 PDF.',exact=False).wait_for();assert page.locator('.ppf-event-card').count()==3
 assert page.get_by_role('button',name='Approuver le brouillon local').is_disabled();assert page.get_by_role('button',name='Ajouter les cartes sélectionnées au brouillon').is_disabled()
 assert page.get_by_label('Texte visible des équipes · carte 1',exact=True).input_value()=='Le camion est en retard.'
 page.get_by_label('Phase de déclenchement · carte 3',exact=True).select_option(label='Livraison');page.locator('#studio-event-review-confirm').check();assert page.get_by_role('button',name='Ajouter les cartes sélectionnées au brouillon').is_enabled()
 for width in [320,390,768,1024,1366]:
  page.set_viewport_size({'width':width,'height':900});page.locator('.ppf-event-card').first.scroll_into_view_if_needed();assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+3'),f'overflow {width}'
 page.set_viewport_size({'width':390,'height':844});page.locator('.ppf-event-card').first.scroll_into_view_if_needed();page.screenshot(path=str(out/'studio-cartes-mobile.png'))
 page.set_viewport_size({'width':1366,'height':900});page.locator('.ppf-event-card').first.scroll_into_view_if_needed();page.screenshot(path=str(out/'studio-cartes-desktop.png'))
 page.get_by_role('button',name='Ajouter les cartes sélectionnées au brouillon').click();page.get_by_text('3 carte(s) ajoutée(s)',exact=False).wait_for();assert page.locator('.ppf-event-card').count()==0
 assert page.locator('[data-path="events.0.title"]').input_value()=='Retard fournisseur';assert page.locator('[data-path="events.2.title"]').input_value()=='Alerte réseau';assert page.get_by_role('button',name='Exporter le brouillon approuvé').is_disabled()
 page.get_by_role('button',name='Approuver le brouillon local').click();assert page.get_by_role('button',name='Exporter le brouillon approuvé').is_enabled()
 with page.expect_download() as dl: page.get_by_role('button',name='Exporter le brouillon approuvé').click()
 downloaded=out/'scenario-export.json';dl.value.save_as(downloaded);import json;data=json.loads(downloaded.read_text());assert len(data['events'])==3;assert all(ev['phaseId'] for ev in data['events']);assert data['phases'][0]['durationMinutes']==30;assert 'SECRET_SCORE' not in downloaded.read_text();assert 'cartes-fictives.pdf' not in downloaded.read_text()
 # The old card library must not be modified by standalone draft import.
 assert page.evaluate('JSON.parse(localStorage.getItem("pp_crisis_library")||"[]").length')==5
 page.evaluate("PP.enterDemoMode('team')");assert page.locator('#studio-event-pdfs').count()==0;assert 'SECRET_SCORE' not in page.locator('body').inner_text();assert not errors,errors
 print('PASS Chromium réel hors-ligne : import cahier des charges, 2 PDF de cartes -> aperçu 3 cartes, phase requise, confidentialité, export JSON, rôle équipe, 5 largeurs. Aucun appel de données externe.');print('Erreurs JS:',errors)
 browser.close()
