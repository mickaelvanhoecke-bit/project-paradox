"""Local browser recipe: synthetic scans only; optionally verify a user-provided original via env."""
import os,threading,http.server,socketserver,tempfile
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
app=Path(__file__).resolve().parents[1]
exe=os.environ['CHROMIUM_EXECUTABLE']
out=Path(tempfile.mkdtemp(prefix='paradox-ocr-test-'))
def pdf(path,lines):
 im=Image.new('RGB',(960,1360),'white')
 d=ImageDraw.Draw(im);f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',35)
 d.multiline_text((70,70),'\n'.join(lines),font=f,fill='black',spacing=20)
 im.save(path,'PDF',resolution=150)
base=out/'scan-fictif.pdf';cards=out/'cartes-fictives.pdf'
pdf(base,['Titre : Projet fictif','Objectifs : Organiser un chantier','Phases :','Phase 1 : Cadrage','Durée : 30 minutes','Phase 2 : Livraison','Indicateurs :','Budget (EUR) : 1000'])
pdf(cards,['Carte événement 1 : Retard fournisseur','Phase : 1','Le camion est en retard.'])
class H(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(app),**kw)
 def log_message(self,*a):pass
class S(socketserver.ThreadingTCPServer):allow_reuse_address=True
srv=S(('127.0.0.1',0),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{srv.server_address[1]}'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':1366,'height':900})
 errors=[];blocked=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 def route(r):
  if r.request.url.startswith(origin+'/'):r.continue_()
  elif 'supabase-js' in r.request.url:r.fulfill(status=200,content_type='application/javascript',body='window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})}')
  else:blocked.append(r.request.url);r.abort()
 page.route('http**',route)
 page.goto(origin+'/index.html',wait_until='domcontentloaded');page.locator('#btn-demo-gm').click();page.locator('[data-tab="gm-tab-studio"]').click()
 page.set_viewport_size({'width':390,'height':844});picker=page.locator('#studio-scenario-pdf');picker.wait_for();picker.set_input_files(str(base))
 ocr=page.get_by_role('button',name='Reconnaître le texte du scan (OCR local)');ocr.wait_for()
 assert page.get_by_role('button',name='Approuver le brouillon local').is_disabled()
 ocr.click();page.get_by_text('Document importé. Relisez tous les champs avant approbation.').wait_for(timeout=90000)
 assert page.locator('[data-path="title"]').input_value()=='Projet fictif'
 assert page.locator('[data-path="phases.0.durationMinutes"]').input_value()=='30'
 assert '1000' in page.locator('[data-path="indicators.0.initialValue"]').input_value()
 page.get_by_role('button',name='Approuver le brouillon local').click()
 page.locator('#studio-cards-ocr').check();page.locator('#studio-event-pdfs').set_input_files(str(cards))
 page.get_by_text('1 carte(s) proposée(s) depuis 1 PDF.',exact=False).wait_for(timeout=90000)
 assert page.get_by_label('Texte visible des équipes · carte 1',exact=True).input_value()=='Le camion est en retard.'
 page.locator('#studio-event-review-confirm').check()
 assert page.get_by_role('button',name='Ajouter les cartes sélectionnées au brouillon').is_enabled()
 page.get_by_role('button',name='Ajouter les cartes sélectionnées au brouillon').click()
 page.get_by_text('1 carte(s) ajoutée(s)',exact=False).wait_for()
 for w in [320,390,768,1024,1366]:
  page.set_viewport_size({'width':w,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+3'),w
 page.evaluate("PP.enterDemoMode('team')")
 assert page.locator('#studio-scenario-pdf').count()==0
 assert not errors,errors
 print('PASS: synthetic scanned PDF and event card, 5 viewport widths, local only, role isolation. External requests blocked:',len(blocked))
 b.close()
srv.shutdown()
