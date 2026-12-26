"""Local chromium smoke: synthetic PDF only by default; optional authorized OCR copy, never printed."""
import os, threading, http.server, socketserver, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
APP=Path(__file__).resolve().parents[1]

def pdf(path,pages):
 objects=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];kids=[]
 for lines in pages:
  page_id=len(objects)+1;kids.append(f'{page_id} 0 R');parts=[]
  for i,line in enumerate(lines):
   cells=line if isinstance(line,list) else [line]
   for j,text in enumerate(cells):
    text=text.replace('\\','\\\\').replace('(','\\(').replace(')','\\)');parts.append(f'BT /F1 12 Tf {50+j*110} {780-i*20} Td ({text}) Tj ET')
  content='\n'.join(parts);objects.extend([f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {page_id+1} 0 R >>',f'<< /Length {len(content)} >>\nstream\n{content}\nendstream'])
 objects[1]=f'<< /Type /Pages /Kids [{" ".join(kids)}] /Count {len(kids)} >>';out='%PDF-1.4\n';offsets=[]
 for i,obj in enumerate(objects,1):offsets.append(len(out));out+=f'{i} 0 obj\n{obj}\nendobj\n'
 x=len(out);out+=f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'+''.join(f'{v:010d} 00000 n \n' for v in offsets)+f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF';path.write_bytes(out.encode('ascii'))

with tempfile.TemporaryDirectory(prefix='pp-classification-browser-') as tmp:
 sample=Path(tmp)/'synthetic.pdf';pdf(sample,[['Titre : Festival fictif','Objectifs operationnels','Ouvrir le site','Contraintes : securite'],[['Phase','Intitule','Duree (min)'],['1','Planification','20'],['2','Ouverture','15'],['Indicateur','Unite','Valeur initiale','Cible','Sens'],['Visiteurs','personnes','0','50','min'],['Cout','EUR','500','300','max']]])
 class H(http.server.SimpleHTTPRequestHandler):
  def __init__(self,*a,**kw):super().__init__(*a,directory=str(APP),**kw)
  def log_message(self,*a):pass
 class S(socketserver.ThreadingTCPServer):allow_reuse_address=True
 server=S(('127.0.0.1',0),H);threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_address[1]}'
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],headless=True,args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote','--single-process']);page=browser.new_page(viewport={'width':1366,'height':900});errors=[];blocked=[];page.on('pageerror',lambda e:errors.append(str(e)))
   def route(r):
    if r.request.url.startswith(origin+'/'):r.continue_()
    elif 'supabase-js' in r.request.url:r.fulfill(status=200,content_type='application/javascript',body='window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})}')
    else:blocked.append(r.request.url);r.abort()
   page.route('http**',route);page.goto(origin+'/index.html',wait_until='domcontentloaded');page.locator('#btn-demo-gm').click();page.locator('[data-tab="gm-tab-studio"]').click();picker=page.locator('#studio-scenario-pdf');picker.wait_for();picker.set_input_files(str(sample));panel=page.locator('.ppf-classification');panel.wait_for();page.get_by_text('Document importé. Relisez tous les champs avant approbation.').wait_for()
   block=panel.locator('.ppf-classification-block').filter(has_text='Objectifs operationnels');block.locator('summary').click();block.get_by_role('button',name='Utiliser la proposition').click();block.locator('textarea').fill('Ouvrir le site');approve=page.get_by_role('button',name='Approuver le brouillon local');apply=panel.get_by_role('button',name='Appliquer le classement au brouillon');assert approve.is_disabled() and apply.is_disabled();panel.locator('.ppf-classification-confirm input').first.check();apply.click();assert page.locator('[data-path="objectives.0"]').input_value()=='Ouvrir le site';assert approve.is_enabled();approve.click();assert page.locator('[data-path="indicators.0.target"]').input_value()=='50';panel.get_by_label('Afficher les blocs de la page').select_option('2');table=panel.locator('.ppf-classification-block').filter(has_text='Valeur initiale');table.locator('summary').click();assert table.locator('table').count()==1
   for width in [320,390,768,1024,1366]:
    page.set_viewport_size({'width':width,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+3'),width
   # Explicit generic profile export/reload, not PDF or any client data.
   profile=panel.locator('details').filter(has_text='Profils de classement réutilisables').first;profile.locator('summary').click();profile.get_by_label('Libellé exact de rubrique').fill('Objectifs operationnels');profile.get_by_label('Destination de la règle').select_option('objectives');profile.get_by_text('Ce libellé est générique',exact=False).check();profile.get_by_role('button',name='Ajouter la règle au profil').click()
   with page.expect_download() as downloaded:profile.get_by_role('button',name='Exporter le profil (règles uniquement)').click()
   rule_path=Path(tmp)/'profil.json';downloaded.value.save_as(rule_path);import json;data=json.loads(rule_path.read_text());assert data=={'version':1,'rules':[{'heading':'Objectifs operationnels','destination':'objectives'}]};profile.get_by_label('Importer un profil de classement JSON').set_input_files(str(rule_path));page.get_by_text('Profil chargé en mémoire.',exact=False).wait_for();print('PASS synthetic structured PDF, table, provenance, assignment/confirmation, profile export/reload, 5 viewport widths, real GM entry')
   private=os.environ.get('PP_PRIVATE_CLASSIFICATION_PDF')
   if private:
    picker.set_input_files(private);page.get_by_text('Document importé. Relisez tous les champs avant approbation.').wait_for(timeout=90000);assert panel.get_by_label('Afficher les blocs de la page').locator('option').count()==12;assert approve.is_disabled();summary=panel.locator('.ppf-classification-summary').inner_text();assert '12 page(s)' in summary;assert 'suggestion(s)' in summary
    # Only local simulated assignment, no publication and no output of private text.
    assignment=False
    for number in range(1,13):
     panel.get_by_label('Afficher les blocs de la page').select_option(str(number));candidates=panel.locator('button').filter(has_text='Utiliser la proposition')
     if candidates.count():
      candidate=candidates.first;candidate.locator('xpath=ancestor::details[1]').locator('summary').click();candidate.click();panel.locator('.ppf-classification-confirm input').first.check();apply.click();assert panel.get_by_text('Propositions appliquées.',exact=False).is_visible();assignment=True;break
    assert assignment
    for width in [390,1366]:
     page.set_viewport_size({'width':width,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+3')
    print('PASS authorized 12-page OCR copy, local GM import/review/assignment, mobile and desktop; no document content logged')
   page.evaluate("PP.enterDemoMode('team')");assert page.locator('.ppf-classification').count()==0;assert not errors,errors;print('PASS role teardown; external requests blocked:',len(blocked));browser.close()
 finally:server.shutdown()
