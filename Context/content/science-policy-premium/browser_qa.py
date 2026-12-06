"""Actual isolated Chromium preview QA. No production site or service is contacted."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,re
HERE=Path(__file__).resolve().parent
PAGE=HERE/'review.html'
OUT=HERE/'browser-results.json'
def run():
  results={'preview':str(PAGE),'checks':[],'issues':[],'scope':'local standalone review artifact only; no production, login or Supabase'}
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    page=browser.new_page(viewport={'width':1365,'height':900},device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(PAGE.as_uri(),wait_until='load')
    page.wait_for_timeout(500)
    title=page.title()
    results['checks'].append({'name':'page-load/title','pass':'Science Policy' in title,'title':title})
    ids=page.locator('section[id^="science-policy-premium-b"]').count()
    results['checks'].append({'name':'15 lesson sections render','pass':ids==15,'count':ids})
    imgs=page.locator('img').evaluate_all('(els)=>els.map(e=>({src:e.getAttribute("src"),complete:e.complete,naturalWidth:e.naturalWidth,alt:e.alt}))')
    unloaded=[i for i in imgs if not i['complete'] or i['naturalWidth']==0]
    results['checks'].append({'name':'all local diagrams/photos load','pass':not unloaded,'count':len(imgs),'unloaded':unloaded})
    results['checks'].append({'name':'all images have alt text','pass':all(i['alt'].strip() for i in imgs),'missing':[i['src'] for i in imgs if not i['alt'].strip()]})
    details=page.locator('#science-policy-premium-practice > details')
    results['checks'].append({'name':'40 practice questions render','pass':details.count()==40,'count':details.count()})
    first=details.first
    first.locator('summary').first.focus(); page.keyboard.press('Enter')
    keyboard_open=first.get_attribute('open') is not None
    results['checks'].append({'name':'native disclosure keyboard opens','pass':keyboard_open})
    reveal=first.locator('details.answer-reveal')
    reveal.locator('summary').focus(); page.keyboard.press('Enter')
    results['checks'].append({'name':'option explanations render after open','pass':first.locator('ul li').count()==4,'count':first.locator('ul li').count()})
    source_links=page.locator('a[href^="#science-policy-premium-source-"]').count()
    results['checks'].append({'name':'source references render','pass':source_links>0,'count':source_links})
    pyq_link=page.locator('a[href$="TASK_008A_PYQ_EVIDENCE_BANK.json"]').last
    pyq_href=pyq_link.get_attribute('href') if pyq_link.count() else ''
    pyq_path=(HERE/pyq_href).resolve() if pyq_href else HERE/'missing-pyq-source'
    results['checks'].append({'name':'standalone PYQ evidence link resolves locally','pass':pyq_path.is_file(),'href':pyq_href})
    results['checks'].append({'name':'no page JavaScript errors','pass':not errors,'errors':errors})
    page.screenshot(path=str(HERE/'preview-desktop.png'),full_page=False)
    page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(150)
    overflow=page.evaluate('document.documentElement.scrollWidth > window.innerWidth')
    results['checks'].append({'name':'390px layout no horizontal page overflow','pass':not overflow,'scrollWidth':page.evaluate('document.documentElement.scrollWidth'),'viewport':390})
    page.screenshot(path=str(HERE/'preview-mobile.png'),full_page=False)
    bad=[c for c in results['checks'] if not c['pass']]
    results['status']='PASS' if not bad else 'FAIL';results['issues']=bad
    browser.close()
  OUT.write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8')
  print(json.dumps(results,indent=2,ensure_ascii=False))
  raise SystemExit(1 if results['issues'] else 0)
if __name__=='__main__':run()
