from playwright.sync_api import sync_playwright
from pathlib import Path
import re
base=Path(__file__).resolve().parents[1]/'public'
logic=(base/'assets/logic.js').read_text(encoding='utf-8')
app=(base/'assets/app.js').read_text(encoding='utf-8')
app=re.sub(r'^import\s*\{.*?\}\s*from\s*["\']\.\/logic\.js["\'];', '', app, flags=re.M|re.S)
logic=re.sub(r'^export\s+', '', logic, flags=re.M)
style=(base/'styles.css').read_text(encoding='utf-8')
mock_db=r"""
  (function(){
    const store=new Map();
    Object.defineProperty(window,'indexedDB',{configurable:true,value:{
      open(){
        const r={};
        const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
          const tx={objectStore(){
            return {
              get(key){
                const q={};queueMicrotask(()=>{q.result=store.get(key);q.onsuccess?.();});return q;
              },
              put(value,key){store.set(key,value);queueMicrotask(()=>tx.oncomplete?.());}
            };
          }};
          return tx;
        }};
        queueMicrotask(()=>{r.result=db;r.onsuccess?.();});
        return r;
      }
    }});
  })();
"""
html=f'<html lang="ru"><head><meta charset="UTF-8"><style>{style}</style></head><body><div id="app"></div><script>{mock_db}\n{logic}\n{app}</script></body></html>'
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    for label,viewport in [('desktop',{'width':1440,'height':1000}),('mobile',{'width':390,'height':844}),('small',{'width':320,'height':700})]:
        page=browser.new_page(viewport=viewport,device_scale_factor=1)
        errors=[]
        page.on('pageerror',lambda err: errors.append(str(err)))
        page.set_content(html,wait_until='load',timeout=10000)
        page.wait_for_timeout(400)
        assert 'Вероника' in page.locator('body').inner_text()
        assert not page.locator('.error-banner').count(), f'storage error: {page.locator(".error-banner").all_inner_texts()}'
        w=page.evaluate('document.documentElement.scrollWidth')
        print(label,'width=',w,'viewport=',viewport['width'],'errors=',errors)
        if w>viewport['width']+1:
            offenders=page.evaluate('''() => [...document.querySelectorAll("*")].filter(e => e.getBoundingClientRect().right > innerWidth+0.5).slice(0,25).map(e => [e.tagName,e.className,e.getBoundingClientRect().right,e.scrollWidth])''')
            print('offenders',offenders)
        assert w<=viewport['width']+1,'horizontal overflow'
        if label=='desktop':
            page.locator('[data-action="task-add"]').first.click()
            page.locator('dialog input[name=title]').fill('Проверка мобильного приложения')
            page.locator('dialog button[type=submit]').click()
            page.wait_for_timeout(150)
            assert 'Задание добавлено' in page.locator('#toast').inner_text()
            page.locator('a[href="#/tasks"]').first.click()
            page.wait_for_timeout(150)
            assert page.locator('.task-item').count()>=1
            page.locator('a[href="#/assistant"]').first.click()
            page.wait_for_timeout(150)
            assert 'Предлагаемый порядок' in page.locator('body').inner_text()
            page.locator('a[href="#/calendar"]').first.click()
            page.wait_for_timeout(150)
            assert page.locator('.calendar-day').count()==42
            page.locator('a[href="#/schedule"]').first.click()
            page.wait_for_timeout(100)
            assert page.locator('.day-panel').count()==6
            # Проверяем создание и редактирование урока через формы
            page.locator('[data-action=lesson-add]').first.click()
            page.locator('dialog select[name=weekday]').select_option('1')
            page.locator('dialog select[name=subjectId]').select_option('rus')
            page.locator('dialog input[name=startTime]').fill('10:00')
            page.locator('dialog input[name=endTime]').fill('10:45')
            page.locator('dialog button[type=submit]').click()
            assert page.locator('.schedule-lesson').count()==1
            page.locator('[data-action="lesson-edit"]').first.click()
            page.locator('dialog input[name=endTime]').fill('10:50')
            page.locator('dialog button[type=submit]').click()
            assert '10:50' in page.locator('.schedule-lesson').first.inner_text()
            # Запись ДЗ непосредственно из расписания: предмет выбран автоматически.
            page.locator('[data-action="lesson-homework"]').first.click()
            assert page.locator('dialog select[name=subjectId]').input_value() == 'rus'
            assert page.locator('dialog input[name=dueDate]').input_value() != ''
            assert 'Дата предложена по расписанию' in page.locator('dialog').inner_text()
            page.locator('dialog input[name=title]').fill('Выучить правило из расписания')
            page.locator('dialog button[type=submit]').click()
            assert 'Задание добавлено' in page.locator('#toast').inner_text()
            page.locator('a[href="#/calendar"]').first.click()
            page.locator('.calendar-day').first.click()
            page.locator('#day-new-task').click()
            assert page.locator('dialog input[name=dueDate]').input_value() != ''
            page.locator('dialog input[name=title]').fill('ДЗ с выбранного дня календаря')
            page.locator('dialog button[type=submit]').click()
            assert 'Задание добавлено' in page.locator('#toast').inner_text()
            page.locator('a[href="#/timer"]').first.click()
            page.wait_for_timeout(100)
            assert page.locator('#timer-count').inner_text().count(':')==1
            page.locator('[data-action="timer-start"]').click()
            page.locator('[data-action="timer-pause"]').click()
            page.locator('a[href="#/stats"]').first.click()
            page.wait_for_timeout(100)
            assert 'Мои достижения' in page.locator('body').inner_text()
            page.locator('a[href="#/settings"]').first.click()
            page.wait_for_timeout(100)
            assert page.locator('#settings-form').count()==1
            page.locator('a[href="#/home"]').first.click()
            page.wait_for_timeout(150)
        if label!='small':
            page.screenshot(path=str(base.parent.parent/f'smartschool-{label}.png'),full_page=True)
        if errors:raise RuntimeError(errors)
        page.close()
    browser.close()
