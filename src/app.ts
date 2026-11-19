import {
  type AppData, type SchoolTask, type Lesson, type Subject, type SchoolEvent,
  dateKey, dateShift, daysUntil, priority, rankedTasks, planTasks, getStats,
  lessonConflict, nextLessonDate, defaultData, demoData, validateImport
} from './logic.js';

type Page = 'home' | 'schedule' | 'tasks' | 'calendar' | 'assistant' | 'timer' | 'stats' | 'settings';
interface TimerState {
  mode: 'focus' | 'break';
  running: boolean;
  startedAt: number | null;
  elapsedSeconds: number;
  totalSeconds: number;
  taskId: string | null;
}
const pages: {key:Page; name:string; icon:string; short:string}[] = [
  {key:'home',name:'Главная',icon:'⌂',short:'Главная'},
  {key:'schedule',name:'Расписание',icon:'▦',short:'Уроки'},
  {key:'tasks',name:'Домашние задания',icon:'☑',short:'Задания'},
  {key:'calendar',name:'Календарь',icon:'▣',short:'Календарь'},
  {key:'assistant',name:'Умный помощник',icon:'✦',short:'Помощник'},
  {key:'timer',name:'Таймер концентрации',icon:'◷',short:'Таймер'},
  {key:'stats',name:'Статистика',icon:'▥',short:'Прогресс'},
  {key:'settings',name:'Настройки',icon:'⚙',short:'Ещё'}
];
const dayNames=['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье'];
const defaultTimer = ():TimerState=>({mode:'focus',running:false,startedAt:null,elapsedSeconds:0,totalSeconds:25*60,taskId:null});
let timer:TimerState=defaultTimer();
let data:AppData=defaultData();
let page:Page='home';
let taskFilter='all';
let taskSearch='';
let calMonth = new Date();
let modal: HTMLDialogElement | null = null;
let savePending=false;
let storageError='';
let toastTimeout:number|undefined;
const app=document.getElementById('app') as HTMLDivElement;
const titleFor=(id:string)=>data.subjects.find(s=>s.id===id)?.name ?? 'Без предмета';
const colorFor=(id:string)=>data.subjects.find(s=>s.id===id)?.color ?? '#8b98aa';
const escapeHtml=(value:unknown):string=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));
const id=()=> typeof crypto!=='undefined' && 'randomUUID' in crypto?crypto.randomUUID():`id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const now=()=>dateKey(new Date());
const localFormat=(key:string,opts:Intl.DateTimeFormatOptions={day:'numeric',month:'long'})=>new Date(`${key}T12:00:00`).toLocaleDateString('ru-RU',opts);
const dueLabel=(day:string)=>{
  const diff=daysUntil(day,now());
  return diff < 0?`Просрочено на ${-diff} дн.`:diff===0?'Сегодня':diff===1?'Завтра':localFormat(day,{day:'numeric',month:'short'});
};
const taskStatusName=(status:SchoolTask['status'])=>({not_started:'Не начато',in_progress:'В работе',completed:'Готово'}[status]);
const taskStatusNext=(status:SchoolTask['status']):SchoolTask['status']=>status==='not_started'?'in_progress':status==='in_progress'?'completed':'not_started';
const weekday=(d:Date)=>d.getDay()===0?7:d.getDay();
function subjectDot(subjectId:string) {return `<span class="subject-dot" style="--dot:${escapeHtml(colorFor(subjectId))}"></span>`}
function pillStatus(task:SchoolTask):string{
  const days=daysUntil(task.dueDate,now());
  const kind=task.status==='completed'?'done':days<0?'late':days<=1?'soon':'normal';
  const text=task.status==='completed'?'Выполнено':dueLabel(task.dueDate);
  return `<span class="pill ${kind}">${escapeHtml(text)}</span>`;
}

function openDatabase():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('smartschool-lite-v1',1);
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('settings'))db.createObjectStore('settings');};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function dbGet<T>(key:string):Promise<T|undefined>{
  const db=await openDatabase();
  try {
    return await new Promise<T|undefined>((resolve,reject)=>{
      const tx=db.transaction('settings','readonly');
      const req=tx.objectStore('settings').get(key);
      req.onsuccess=()=>resolve(req.result as T|undefined);
      req.onerror=()=>reject(req.error);
    });
  } finally {db.close();}
}
async function dbPut(key:string,value:unknown):Promise<void>{
  const db=await openDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('settings','readwrite');
      tx.objectStore('settings').put(value,key);
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
function persist(){
  if(savePending)return;
  savePending=true;
  queueMicrotask(async()=>{
    savePending=false;
    try {await Promise.all([dbPut('data',data),dbPut('timer',timer)]);}
    catch {storageError='Не удалось сохранить данные в браузере. Экспортируйте резервную копию.';render();}
  });
}
async function init(){
  try{
    const saved=await dbGet<AppData>('data');
    if(saved) { data=validateImport(saved); data.isDemo=saved.isDemo===true; }
    else data=defaultData();
    const t=await dbGet<TimerState>('timer');
    if(t && (t.mode==='focus'||t.mode==='break') && t.totalSeconds>0 && t.totalSeconds<=10800
      && Number.isFinite(t.elapsedSeconds)) timer=t;
    else { timer.totalSeconds=data.settings.focusMinutes*60; }
  }catch{data=defaultData();storageError='Хранилище недоступно. Данные могут не сохраняться.';}
  page=readHash();
  applyTheme();
  render();
  setInterval(tick,1000);
}
function readHash():Page{
  const candidate=location.hash.replace('#/','') as Page;
  return pages.some(p=>p.key===candidate)?candidate:'home';
}
window.addEventListener('hashchange',()=>{page=readHash();render();});
function navigate(to:Page){
  if(page===to){render();return;}
  location.hash=`/${to}`;
}
function applyTheme(){document.documentElement.dataset.theme=data.settings.theme;}
function showToast(message:string){
  const box=document.getElementById('toast');
  if(!box)return;
  box.textContent=message;
  box.classList.add('show');
  if(toastTimeout) clearTimeout(toastTimeout);
  toastTimeout=window.setTimeout(()=>box.classList.remove('show'),3500);
}
function topHeader(){
  return `<div class="topbar"><div class="breadcrumb">
     <div class="eyebrow">ПЛАНИРОВЩИК / ${escapeHtml(pages.find(p=>p.key===page)?.name)}</div>
     <h1>${escapeHtml(page==='home'?'Хорошего учебного дня!':pages.find(p=>p.key===page)?.name)}</h1>
     </div><div class="top-actions">
      <span class="date-chip">◷ ${localFormat(now(),{weekday:'short',day:'numeric',month:'long'})}</span>
      <button class="btn btn-primary add-top" data-action="task-add">＋ Новое задание</button>
      <span class="avatar">${escapeHtml((data.settings.displayName||'У').slice(0,1).toUpperCase())}</span>
     </div></div>`;
}
function sidebar(){
  return `<aside class="sidebar">
      <a class="brand" href="#/home"><span class="brand-mark">✳</span><span><strong>Школьный планировщик</strong><small>Вероника · 7.2 класс</small></span></a>
      <div class="section-label">МОЁ ПРОСТРАНСТВО</div>
      <nav class="main-nav">${pages.map(p=>`<a href="#/${p.key}" class="nav-link ${page===p.key?'selected':''}"><span class="nav-icon">${p.icon}</span><span>${p.name}</span></a>`).join('')}</nav>
      <div class="sidebar-foot"><div class="side-motivation"><span class="side-star">✦</span><strong>Маленькие шаги — большой результат</strong><p>Успех складывается из ежедневных усилий.</p></div><div class="offline-note">● Без регистрации и платных сервисов</div></div>
    </aside>`;
}
function mobileNav(){
  return `<nav class="bottom-nav">${(['home','schedule','tasks','assistant','settings'] as Page[]).map(key=>{
    const p=pages.find(x=>x.key===key)!;
    return `<a class="${page===key?'selected':''}" href="#/${key}"><span>${p.icon}</span><small>${p.short}</small></a>`;
  }).join('')}</nav>`;
}
function demoBanner(){
  return data.isDemo?`<div class="demo-banner"><div><strong>✦ Демонстрационный режим</strong><span>Это примеры заданий, а не ваши личные данные.</span></div><button class="btn btn-outline" data-action="clear-demo">Начать с нуля</button></div>`:'';
}
function card(label:string,value:string,icon:string,accent:string,note:string){
  return `<div class="metric-card"><div class="metric-icon" style="--accent:${accent}">${icon}</div><span class="metric-label">${escapeHtml(label)}</span><strong class="metric-number">${escapeHtml(value)}</strong><span class="metric-note">${escapeHtml(note)}</span></div>`;
}
function progressRing(pct:number){
  return `<div class="ring" style="--progress:${pct}"><div><b>${pct}%</b><small>готово</small></div></div>`;
}
function blank(message:string,action?:string){
  return `<div class="blank"><div class="blank-icon">✧</div><strong>${escapeHtml(message)}</strong>${action?`<p>${escapeHtml(action)}</p>`:''}</div>`;
}
function taskListItem(task:SchoolTask,compact=false):string{
  return `<div class="task-item">
    <button class="task-check ${task.status==='completed'?'checked':''}" title="Изменить статус" aria-label="Изменить статус" data-action="task-toggle" data-id="${escapeHtml(task.id)}">${task.status==='completed'?'✓':''}</button>
    <div class="task-main"><div class="task-subject">${subjectDot(task.subjectId)}${escapeHtml(titleFor(task.subjectId))}</div>
    <strong class="${task.status==='completed'?'struck':''}">${escapeHtml(task.title)}</strong>
    ${compact?'':`<small>${escapeHtml(task.description||taskStatusName(task.status))} · ${task.estimatedMinutes} мин.</small>`}</div>
    <div class="task-trailing">${pillStatus(task)}${compact?'':`<button class="icon-btn" aria-label="Изменить задание" title="Изменить" data-action="task-edit" data-id="${escapeHtml(task.id)}">⋯</button>`}</div>
  </div>`;
}
function renderHome(){
  const s=getStats(data,now());
  const todayLessons=data.lessons.filter(l=>l.weekday===weekday(new Date())).sort((a,b)=>a.startTime.localeCompare(b.startTime));
  const next=rankedTasks(data.tasks,now()).slice(0,5);
  const plan=planTasks(data.tasks,now(),data.settings.dailyStudyLimitMinutes);
  const first=plan.selected[0];
  return `<div class="welcome-banner"><div><span class="welcome-label">✦ 7.2 КЛАСС · ТВОЙ ПЛАН НА СЕГОДНЯ</span><h2>Привет, ${escapeHtml(data.settings.displayName)}! <span>👋</span></h2>
    <p>Каждое выполненное задание приближает тебя к цели. Ты справишься!</p>
    <button class="btn btn-white" data-action="task-add">＋ Добавить задание</button></div>
    <div class="welcome-art" aria-hidden="true"><div class="art-circle circle-one"></div><div class="art-circle circle-two"></div><div class="art-book">📚</div><span class="art-sparkle">✦</span></div>
    </div>
    <div class="metric-grid">
      ${card('Всего заданий',String(s.total),'▤','#e7dcff','За всё время')}
      ${card('Выполнено',String(s.completed),'✓','#d4f1e7','Отличная работа!')}
      ${card('Осталось',String(s.active),'◷','#ffecd7','Требуют внимания')}
      ${card('Просрочено',String(s.overdue),'!','#ffe0df',s.overdue?'Проверь сроки':'Всё под контролем')}
    </div>
    <div class="dashboard-grid">
      <section class="panel panel-tasks"><div class="panel-heading"><div><h3>Ближайшие задания</h3><p>Планируй и отмечай выполнение</p></div><a class="mini-link" href="#/tasks">Все задания →</a></div>
        ${next.length?next.map(t=>taskListItem(t,true)).join(''):blank('Нет невыполненных заданий','Можно добавить новое задание.')}
      </section>
      <section class="panel panel-progress"><div class="panel-heading"><div><h3>Мой прогресс</h3><p>Твои результаты</p></div></div>
        ${progressRing(s.percent)}
        <div class="progress-caption">${s.completed} из ${s.total} заданий завершено</div>
        <a class="btn btn-ghost btn-full" href="#/stats">Посмотреть статистику →</a>
      </section>
      <section class="panel panel-schedule"><div class="panel-heading"><div><h3>Уроки сегодня</h3><p>${localFormat(now(),{weekday:'long',day:'numeric',month:'long'})}</p></div><a class="mini-link" href="#/schedule">Расписание →</a></div>
       ${todayLessons.length?todayLessons.map((l,i)=>`<div class="lesson-row"><span class="lesson-number">${i+1}</span><span class="lesson-time">${escapeHtml(l.startTime)}<small>${escapeHtml(l.endTime)}</small></span><span class="lesson-color" style="--dot:${escapeHtml(colorFor(l.subjectId))}"></span><strong>${escapeHtml(titleFor(l.subjectId))}</strong></div>`).join(''):blank('Уроков на сегодня нет','Добавь своё расписание.')}
      </section>
      <section class="assistant-panel"><div class="assistant-icon">✦</div><div><span class="assistant-small">УМНЫЙ ПОМОЩНИК</span><h3>Твой следующий шаг</h3><p>${first?`Начни с «${escapeHtml(first.title)}». ${escapeHtml(priority(first,now()).reasons[0])}, потребуется примерно ${first.estimatedMinutes} минут.`:'Новых заданий нет. Время отдохнуть или подготовиться к следующей неделе!'}</p><a class="btn btn-white" href="#/assistant">Открыть учебный план →</a></div></section>
    </div>`;
}
function renderSchedule(){
  return `<div class="page-intro"><div><h2>Расписание на неделю</h2><p>Добавляй и меняй уроки. Кнопка «Записать ДЗ» сразу выберет предмет и предложит дату следующего урока.</p></div>
    <div class="intro-actions"><button class="btn btn-outline" data-action="subject-add">＋ Добавить предмет</button><button class="btn btn-primary" data-action="lesson-add">＋ Добавить урок</button></div></div>
    <div class="schedule-grid">${dayNames.slice(0,6).map((day,i)=>{
      const lessons=data.lessons.filter(l=>l.weekday===i+1).sort((a,b)=>a.startTime.localeCompare(b.startTime));
      return `<section class="day-panel"><div class="day-head"><strong>${day}</strong><span>${lessons.length} ур.</span></div>
        ${lessons.length?lessons.map(l=>`<div class="schedule-lesson" style="--lesson:${escapeHtml(colorFor(l.subjectId))}"><small>${escapeHtml(l.startTime)} – ${escapeHtml(l.endTime)}</small><strong>${escapeHtml(titleFor(l.subjectId))}</strong><div class="lesson-actions"><button type="button" class="lesson-action" data-action="lesson-edit" data-id="${escapeHtml(l.id)}" aria-label="Изменить урок ${escapeHtml(titleFor(l.subjectId))}">✎ Изменить</button><button type="button" class="lesson-action lesson-action-homework" data-action="lesson-homework" data-id="${escapeHtml(l.id)}" aria-label="Записать домашнее задание по предмету ${escapeHtml(titleFor(l.subjectId))}">＋ Записать ДЗ</button></div></div>`).join(''):blank('Выходной или нет уроков')}
        <button class="add-lesson" data-action="lesson-add" data-day="${i+1}">＋ Добавить</button>
      </section>`;
    }).join('')}</div>`;
}
function renderTasks(){
  let list=[...data.tasks];
  if(taskFilter==='active')list=list.filter(t=>t.status!=='completed');
  if(taskFilter==='done')list=list.filter(t=>t.status==='completed');
  if(taskFilter==='late')list=list.filter(t=>t.status!=='completed'&&t.dueDate<now());
  if(taskSearch.trim())list=list.filter(t=>(t.title+' '+titleFor(t.subjectId)+' '+t.description).toLocaleLowerCase('ru').includes(taskSearch.trim().toLocaleLowerCase('ru')));
  list.sort((a,b)=>(a.status==='completed'?1:0)-(b.status==='completed'?1:0)||a.dueDate.localeCompare(b.dueDate));
  return `<div class="page-intro"><div><h2>Домашние задания</h2><p>Записывай домашнюю работу, меняй задания и отмечай выполненное. Записи сохраняются автоматически.</p></div><button class="btn btn-primary" data-action="task-add">＋ Новое задание</button></div>
    <section class="panel full-panel"><div class="toolbar"><div class="tabs">${[['all','Все'],['active','Активные'],['done','Выполненные'],['late','Просроченные']].map(([k,v])=>`<button class="tab ${taskFilter===k?'active':''}" data-action="filter" data-filter="${k}">${v}</button>`).join('')}</div>
      <input class="search-input" id="task-search" aria-label="Поиск заданий" placeholder="⌕ Поиск заданий..." value="${escapeHtml(taskSearch)}"></div>
      <div class="task-list">${list.length?list.map(t=>taskListItem(t)).join(''):blank('Заданий по фильтру нет','Измените фильтр или добавьте новое задание.')}</div></section>`;
}
function renderCalendar(){
  const year=calMonth.getFullYear(),month=calMonth.getMonth();
  const first=new Date(year,month,1);
  const dayStart=(first.getDay()+6)%7;
  const gridStart=new Date(year,month,1-dayStart);
  const cells=Array.from({length:42},(_,i)=>{
    const d=new Date(gridStart.getFullYear(),gridStart.getMonth(),gridStart.getDate()+i);
    const key=dateKey(d);
    const tasks=data.tasks.filter(t=>t.dueDate===key);
    const events=data.events.filter(e=>e.date===key);
    return `<button class="calendar-day ${d.getMonth()===month?'':'other-month'} ${key===now()?'today':''}" data-action="calendar-day" data-date="${key}"><span class="day-number">${d.getDate()}</span>
      <span class="calendar-marks">${tasks.slice(0,2).map(t=>`<span class="cal-chip" style="--dot:${escapeHtml(colorFor(t.subjectId))}">${escapeHtml(titleFor(t.subjectId))}</span>`).join('')}${events.slice(0,1).map(e=>`<span class="cal-chip event-chip">${escapeHtml(e.title)}</span>`).join('')}</span>
      ${tasks.length+events.length>3?`<small>+${tasks.length+events.length-3}</small>`:''}</button>`;
  }).join('');
  return `<div class="page-intro"><div><h2>Календарь</h2><p>Все важные даты, домашние задания и контрольные.</p></div><button class="btn btn-primary" data-action="event-add">＋ Добавить событие</button></div>
    <section class="panel calendar-panel"><div class="calendar-top"><h3>${new Date(year,month,1).toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</h3><div><button class="icon-btn" data-action="cal-prev" aria-label="Предыдущий месяц">‹</button><button class="btn btn-outline btn-small" data-action="cal-today">Сегодня</button><button class="icon-btn" data-action="cal-next" aria-label="Следующий месяц">›</button></div></div>
      <div class="calendar-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<span class="weekday-label">${d}</span>`).join('')}${cells}</div></section>`;
}
function renderAssistant(){
  const plan=planTasks(data.tasks,now(),data.settings.dailyStudyLimitMinutes);
  return `<div class="page-intro"><div><h2>Умный учебный помощник ✦</h2><p>Не нейросеть: прозрачный алгоритм, который учитывает именно твои задания.</p></div><a href="#/settings" class="btn btn-outline">⚙ Лимит времени</a></div>
  <div class="assistant-hero"><div class="assistant-symbol">✦</div><div><span>ПЕРСОНАЛЬНЫЙ ПЛАН</span><h3>Давай распределим твоё время</h3><p>У тебя ${data.tasks.filter(t=>t.status!=='completed').length} активных заданий. На сегодня доступно ${data.settings.dailyStudyLimitMinutes} минут.</p></div></div>
  <div class="assistant-grid"><section class="panel"><div class="panel-heading"><div><h3>Предлагаемый порядок</h3><p>Приоритеты рассчитаны по сроку, сложности и длительности</p></div></div>
    ${plan.selected.length?plan.selected.map((t,i)=>`<div class="plan-row"><span class="plan-index">${i+1}</span><div><strong>${escapeHtml(t.title)}</strong><span>${subjectDot(t.subjectId)}${escapeHtml(titleFor(t.subjectId))} · ${t.estimatedMinutes} мин.</span><small>${escapeHtml(priority(t,now()).reasons.join(' · '))}</small></div><span class="score-tag">${priority(t,now()).score} бал.</span></div>`).join(''):blank('На сегодня нет запланированных задач','Можно добавить новое домашнее задание.')}
    <div class="plan-total"><span>Всего в плане</span><strong>${plan.minutes} из ${data.settings.dailyStudyLimitMinutes} мин.</strong></div>
    ${plan.remaining.length?`<div class="overload"><strong>Обрати внимание</strong><p>${plan.remaining.length} заданий не поместилось в дневной лимит (${plan.totalMinutes-plan.minutes} мин.). Их официальные сроки не меняются. Проверь, нет ли среди них срочных!</p></div>`:''}
    </section>
    <div class="assistant-side"><section class="panel"><h3>Как принимается решение?</h3><p class="muted">Сначала учитывается срок: чем он ближе, тем выше приоритет. Затем учитываются сложность и длительность работы.</p>
    <div class="rule-line"><span>Срок сегодня</span><b>+5</b></div><div class="rule-line"><span>Срок завтра</span><b>+4</b></div><div class="rule-line"><span>Сложная задача</span><b>+3</b></div><div class="rule-line"><span>Дольше 45 минут</span><b>+2</b></div>
    <p class="fine-print">Алгоритм не меняет оценки и не выполняет задания вместо ученика. Рекомендации можно изменить.</p></section>
    <section class="panel mini-tip"><span>💡</span><strong>Маленький совет</strong><p>Попробуй выполнить одно сложное задание, затем сделай небольшой перерыв. Таймер поможет сосредоточиться.</p><a href="#/timer">Перейти к таймеру →</a></section></div>
  </div>`;
}
function remainingSeconds(){
  if(!timer.running||!timer.startedAt)return Math.max(0,timer.totalSeconds-timer.elapsedSeconds);
  return Math.max(0,timer.totalSeconds-timer.elapsedSeconds-Math.floor((Date.now()-timer.startedAt)/1000));
}
function currentElapsed(){
  return timer.elapsedSeconds+(timer.running&&timer.startedAt?Math.floor((Date.now()-timer.startedAt)/1000):0);
}
function fmtSeconds(sec:number){return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;}
function renderTimer(){
  const rem=remainingSeconds(), pct=Math.min(100,100*rem/timer.totalSeconds);
  return `<div class="page-intro"><div><h2>Таймер концентрации</h2><p>Чередуй работу и отдых, чтобы легче сосредоточиться.</p></div></div>
    <section class="timer-panel"><div class="timer-tabs"><button data-action="timer-mode" data-mode="focus" class="${timer.mode==='focus'?'active':''}">✎ Занятие</button><button data-action="timer-mode" data-mode="break" class="${timer.mode==='break'?'active':''}">☕ Перерыв</button></div>
    <div class="timer-circle" id="timer-circle" style="--timer-progress:${pct}%"><div class="timer-inner"><span>${timer.mode==='focus'?'ВРЕМЯ УЧИТЬСЯ':'ВРЕМЯ ОТДОХНУТЬ'}</span><strong id="timer-count">${fmtSeconds(rem)}</strong><small>${timer.running?'Таймер работает':timer.elapsedSeconds?'Пауза':'Готов к старту'}</small></div></div>
    <div class="timer-buttons"><button class="btn btn-primary" data-action="${timer.running?'timer-pause':'timer-start'}">${timer.running?'Ⅱ Пауза':'▶ '+(timer.elapsedSeconds?'Продолжить':'Начать')}</button><button class="btn btn-outline" data-action="timer-reset">↻ Сбросить</button><button class="btn btn-outline" data-action="timer-finish">✓ Завершить</button></div>
    <div class="timer-task"><label for="timer-task">Над каким заданием работаешь?</label>
    <select id="timer-task"><option value="">Без конкретного задания</option>${data.tasks.filter(t=>t.status!=='completed').map(t=>`<option value="${escapeHtml(t.id)}" ${timer.taskId===t.id?'selected':''}>${escapeHtml(t.title)}</option>`).join('')}</select></div>
    <p class="timer-footnote">Время учёбы записывается в статистику после завершения учебной сессии. Паузы не учитываются.</p>
    </section>`;
}
function renderStats(){
  const s=getStats(data,now());
  const peak=Math.max(1,...s.lastSeven.map(x=>x.completed));
  return `<div class="page-intro"><div><h2>Мои достижения</h2><p>Результаты на основе твоих выполненных заданий и занятий.</p></div></div>
    <div class="metric-grid stats-grid">
      ${card('Выполнено заданий',String(s.completed),'✓','#d4f1e7','За всё время')}
      ${card('Выполнено вовремя',String(s.onTime),'◷','#e7dcff','Соблюдены сроки')}
      ${card('Время учёбы',`${s.minutes} мин.`,'▥','#ffecd7','По завершённым сессиям')}
      ${card('Общий прогресс',`${s.percent}%`,'✦','#d7e8ff','От всех заданий')}
    </div>
    <div class="dashboard-grid stats-panels"><section class="panel"><div class="panel-heading"><div><h3>Выполненные задания</h3><p>Последние 7 дней</p></div></div>
      ${s.completed?`<div class="bar-chart">${s.lastSeven.map(d=>`<div class="bar-col"><span class="bar-value">${d.completed||''}</span><div class="bar-track"><span style="height:${Math.max(d.completed?8:0,100*d.completed/peak)}%"></span></div><small>${localFormat(d.date,{weekday:'short'})}</small></div>`).join('')}</div>`:blank('Пока нет статистики','Отмечай задания выполненными.')}
    </section>
    <section class="panel"><div class="panel-heading"><div><h3>Что уже получилось?</h3><p>Показатели без выдуманных достижений</p></div></div>${progressRing(s.percent)}
      <div class="stat-explain"><div><span>Выполнено</span><strong>${s.completed}</strong></div><div><span>Осталось</span><strong>${s.active}</strong></div><div><span>Просрочено</span><strong>${s.overdue}</strong></div></div>
    </section></div>`;
}
function renderSettings(){
  return `<div class="page-intro"><div><h2>Настройки</h2><p>Сделай планировщик удобным для себя.</p></div></div>
    <div class="settings-grid"><section class="panel"><div class="panel-heading"><h3>Мой профиль и привычки</h3></div>
      <form id="settings-form" class="settings-form">
        <label>Как тебя называть?<input name="displayName" maxlength="40" value="${escapeHtml(data.settings.displayName)}" required></label>
        <label>Тема оформления<select name="theme"><option value="light" ${data.settings.theme==='light'?'selected':''}>Светлая</option><option value="dark" ${data.settings.theme==='dark'?'selected':''}>Тёмная</option></select></label>
        <label>Дневной лимит занятий (мин.)<input name="dailyStudyLimitMinutes" type="number" min="15" max="600" value="${data.settings.dailyStudyLimitMinutes}" required></label>
        <div class="settings-pair"><label>Занятие (мин.)<input name="focusMinutes" type="number" min="5" max="180" value="${data.settings.focusMinutes}" required></label><label>Перерыв (мин.)<input name="breakMinutes" type="number" min="1" max="60" value="${data.settings.breakMinutes}" required></label></div>
        <label class="check-label"><input type="checkbox" name="soundEnabled" ${data.settings.soundEnabled?'checked':''}> Звук по завершении таймера</label>
        <button class="btn btn-primary" type="submit">Сохранить настройки</button>
      </form></section>
      <section class="panel"><div class="panel-heading"><h3>Мои предметы</h3><button class="btn btn-outline btn-small" data-action="subject-add">＋ Предмет</button></div>
      <div class="subject-manage">${data.subjects.length?data.subjects.map(s=>`<div class="manage-row">${subjectDot(s.id)}<strong>${escapeHtml(s.name)}</strong><button class="icon-btn" title="Редактировать" data-action="subject-edit" data-id="${escapeHtml(s.id)}">✎</button></div>`).join(''):blank('Пока нет предметов','Добавь первый учебный предмет.')}</div>
      </section>
      <section class="panel"><div class="panel-heading"><h3>Мои данные</h3></div><p class="muted">Информация сохраняется только в этом браузере. Сделай резервную копию, чтобы не потерять записи.</p>
        <div class="stack-actions"><button class="btn btn-outline" data-action="export">↓ Скачать копию JSON</button><button class="btn btn-outline" data-action="import">↑ Восстановить из JSON</button>
          <button class="btn btn-outline" data-action="demo-load">✦ Загрузить примеры</button><button class="btn btn-danger" data-action="reset-all">Очистить все данные</button></div>
        <input id="import-file" type="file" accept=".json,application/json" hidden></section>
      <section class="panel about-panel"><div class="panel-heading"><h3>О проекте</h3></div>
        <p>«Умный школьный планировщик» — проект Вероники, ученицы 7.2 класса, по информатике. Разработан с помощью вайб-кодинга.</p>
        <p class="muted">Здесь нет регистрации, облачной базы, рекламы и платных нейросетевых запросов. «Умный помощник» — понятный алгоритм планирования, а не большая языковая модель.</p>
        <p class="fine-print">Не вводите пароли и чужие персональные данные в учебные заметки. При очистке данных браузера записи могут исчезнуть.</p></section></div>`;
}
function render(){
  document.title=`${pages.find(p=>p.key===page)?.name} — Умный школьный планировщик`;
  app.innerHTML=`${sidebar()}<main class="main-content">${topHeader()}${storageError?`<div class="error-banner">${escapeHtml(storageError)}</div>`:''}${demoBanner()}<div class="page-body">${
    page==='home'?renderHome():page==='schedule'?renderSchedule():page==='tasks'?renderTasks():
    page==='calendar'?renderCalendar():page==='assistant'?renderAssistant():page==='timer'?renderTimer():
    page==='stats'?renderStats():renderSettings()
  }</div><footer class="footer">Школьный планировщик · Учимся планировать с удовольствием <span>Данные хранятся только на твоём устройстве</span></footer></main>${mobileNav()}<div id="toast" role="status" aria-live="polite"></div><div id="modal-root"></div>`;
}
function createModal(title:string,body:string,submitText:string,onSubmit:(fd:FormData)=>void,onDelete?:()=>void){
  modal=document.createElement('dialog');
  modal.className='form-dialog';
  modal.innerHTML=`<form class="dialog-form"><div class="dialog-heading"><h3>${escapeHtml(title)}</h3><button type="button" class="icon-btn close-dialog" aria-label="Закрыть">×</button></div>
    <div class="dialog-body">${body}</div><div class="dialog-buttons">${onDelete?'<button type="button" class="btn btn-danger delete-dialog">Удалить</button>':''}<button type="button" class="btn btn-outline close-dialog">Отмена</button><button type="submit" class="btn btn-primary">${escapeHtml(submitText)}</button></div></form>`;
  document.body.append(modal);
  modal.querySelectorAll('.close-dialog').forEach(b=>b.addEventListener('click',()=>modal?.close()));
  modal.querySelector<HTMLButtonElement>('.delete-dialog')?.addEventListener('click',()=>{if(confirm('Удалить эту запись?')){onDelete?.();modal?.close();}});
  modal.querySelector('form')!.addEventListener('submit',event=>{
    event.preventDefault();
    if((event.target as HTMLFormElement).reportValidity())onSubmit(new FormData(event.target as HTMLFormElement));
  });
  modal.addEventListener('close',()=>{modal?.remove();modal=null;});
  modal.showModal();
}
function optionsSubjects(current:string,includeEmpty=false){
  return `${includeEmpty?'<option value="">Без предмета</option>':''}${data.subjects.map(s=>`<option value="${escapeHtml(s.id)}" ${current===s.id?'selected':''}>${escapeHtml(s.name)}</option>`).join('')}`;
}
function field(label:string,name:string,value:string,opts:{type?:string;min?:string;max?:string;maxLength?:number;required?:boolean;placeholder?:string}={}){
  return `<label class="form-field">${escapeHtml(label)}<input name="${name}" type="${opts.type??'text'}" value="${escapeHtml(value)}" ${opts.min?`min="${opts.min}"`:''} ${opts.max?`max="${opts.max}"`:''} ${opts.maxLength?`maxlength="${opts.maxLength}"`:''} ${opts.required?'required':''} ${opts.placeholder?`placeholder="${escapeHtml(opts.placeholder)}"`:''}></label>`;
}
function taskModal(task?:SchoolTask, preset?:{subjectId?:string;dueDate?:string}){
  if(!data.subjects.length){showToast('Сначала добавь предмет в настройках');navigate('settings');return;}
  createModal(task?'Изменить задание':'Новое домашнее задание',`
    ${field('Название задания','title',task?.title??'',{required:true,maxLength:160,placeholder:'Например: решить упражнения № 12–15'})}
    <label class="form-field">Предмет<select name="subjectId" required>${optionsSubjects(task?.subjectId??preset?.subjectId??data.subjects[0].id)}</select></label>
    <label class="form-field">Описание<textarea name="description" rows="3" maxlength="1200">${escapeHtml(task?.description??'')}</textarea></label>
    <div class="form-two">${field('Сдать к дате','dueDate',task?.dueDate??preset?.dueDate??dateShift(now(),1),{type:'date',required:true})}
      ${field('Время (мин.)','estimatedMinutes',String(task?.estimatedMinutes??25),{type:'number',min:'5',max:'360',required:true})}</div>
    ${!task&&preset?.subjectId&&preset?.dueDate?'<p class="form-hint">Дата предложена по расписанию. Проверь её: если урок перенесён, выбери правильный день.</p>':''}
    <label class="form-field">Сложность<select name="difficulty">${[['easy','Лёгкая'],['medium','Средняя'],['hard','Сложная']].map(([k,v])=>`<option value="${k}" ${task?.difficulty===k?'selected':''}>${v}</option>`).join('')}</select></label>
    ${task?`<label class="form-field">Статус<select name="status">${[['not_started','Не начато'],['in_progress','В работе'],['completed','Выполнено']].map(([k,v])=>`<option value="${k}" ${task.status===k?'selected':''}>${v}</option>`).join('')}</select></label>`:''}
   `,task?'Сохранить':'Добавить',fd=>{
    const status=(String(fd.get('status')||'not_started')) as SchoolTask['status'];
    const edited:SchoolTask={id:task?.id??id(),title:String(fd.get('title')||'').trim(),subjectId:String(fd.get('subjectId')||''),
      description:String(fd.get('description')||'').trim(),dueDate:String(fd.get('dueDate')),
      difficulty:String(fd.get('difficulty')) as SchoolTask['difficulty'],
      estimatedMinutes:Number(fd.get('estimatedMinutes')),status,
      createdAt:task?.createdAt??new Date().toISOString(),
      completedAt:status==='completed'?(task?.completedAt??new Date().toISOString()):null};
    if(!edited.title||!edited.subjectId||edited.estimatedMinutes<5||!Number.isInteger(edited.estimatedMinutes)){showToast('Проверьте поля');return;}
    if(task)data.tasks=data.tasks.map(x=>x.id===task.id?edited:x);
    else data.tasks.push(edited);
    persist();modal?.close();render();showToast(task?'Задание изменено':'Задание добавлено');
  },task?()=>{data.tasks=data.tasks.filter(x=>x.id!==task.id);persist();render();showToast('Задание удалено');}:undefined);
}
function lessonModal(lesson?:Lesson,day=weekday(new Date())){
  if(!data.subjects.length){showToast('Сначала добавь предмет в настройках');navigate('settings');return;}
  createModal(lesson?'Изменить урок':'Добавить урок',`
    <label class="form-field">Предмет<select name="subjectId" required>${optionsSubjects(lesson?.subjectId??data.subjects[0].id)}</select></label>
    <label class="form-field">День недели<select name="weekday">${dayNames.slice(0,6).map((d,i)=>`<option value="${i+1}" ${(lesson?.weekday??day)===i+1?'selected':''}>${d}</option>`).join('')}</select></label>
    <div class="form-two">${field('Начало','startTime',lesson?.startTime??'08:30',{type:'time',required:true})}
    ${field('Конец','endTime',lesson?.endTime??'09:15',{type:'time',required:true})}</div>
  `,lesson?'Сохранить':'Добавить',fd=>{
    const item:Lesson={id:lesson?.id??id(),subjectId:String(fd.get('subjectId')),weekday:Number(fd.get('weekday')),
      startTime:String(fd.get('startTime')),endTime:String(fd.get('endTime'))};
    if(item.startTime>=item.endTime){showToast('Время окончания должно быть позже начала');return;}
    if(lessonConflict(item,data.lessons)){showToast('Это время пересекается с другим уроком');return;}
    data.lessons=lesson?data.lessons.map(x=>x.id===lesson.id?item:x):[...data.lessons,item];
    persist();modal?.close();render();showToast('Расписание сохранено');
  },lesson?()=>{data.lessons=data.lessons.filter(x=>x.id!==lesson.id);persist();render();showToast('Урок удалён');}:undefined);
}
function subjectModal(subject?:Subject){
  createModal(subject?'Изменить предмет':'Новый предмет',`
    ${field('Название предмета','name',subject?.name??'',{required:true,maxLength:60,placeholder:'Например: Информатика'})}
    <label class="form-field">Цвет предмета<input name="color" type="color" value="${escapeHtml(subject?.color??'#7869e9')}"></label>
  `,subject?'Сохранить':'Добавить',fd=>{
    const item:Subject={id:subject?.id??id(),name:String(fd.get('name')||'').trim(),color:String(fd.get('color')||'#7869e9')};
    if(!item.name){showToast('Введите название');return;}
    data.subjects=subject?data.subjects.map(x=>x.id===subject.id?item:x):[...data.subjects,item];
    persist();modal?.close();render();showToast('Предмет сохранён');
  },subject?()=>{
    if(data.lessons.some(x=>x.subjectId===subject.id)||data.tasks.some(x=>x.subjectId===subject.id)||data.events.some(x=>x.subjectId===subject.id)){
      showToast('Сначала переназначь уроки, задания и события этого предмета');return;
    }
    data.subjects=data.subjects.filter(x=>x.id!==subject.id);persist();render();
  }:undefined);
}
function eventModal(event?:SchoolEvent,day=now()){
  createModal(event?'Изменить событие':'Новое событие',`
    ${field('Название события','title',event?.title??'',{required:true,maxLength:160,placeholder:'Например: контрольная по алгебре'})}
    ${field('Дата','date',event?.date??day,{type:'date',required:true})}
    <label class="form-field">Тип<select name="type">${[['test','Контрольная'],['quiz','Проверочная'],['other','Другое']].map(([k,v])=>`<option value="${k}" ${event?.type===k?'selected':''}>${v}</option>`).join('')}</select></label>
    <label class="form-field">Предмет<select name="subjectId">${optionsSubjects(event?.subjectId??'',true)}</select></label>
    <label class="form-field">Заметки<textarea name="notes" rows="3" maxlength="1200">${escapeHtml(event?.notes??'')}</textarea></label>
  `,event?'Сохранить':'Добавить',fd=>{
    const item:SchoolEvent={id:event?.id??id(),title:String(fd.get('title')||'').trim(),date:String(fd.get('date')),
      type:String(fd.get('type')) as SchoolEvent['type'],subjectId:String(fd.get('subjectId')||''),
      notes:String(fd.get('notes')||'').trim()};
    if(!item.title){showToast('Введите название');return;}
    data.events=event?data.events.map(x=>x.id===event.id?item:x):[...data.events,item];
    persist();modal?.close();render();showToast('Событие сохранено');
  },event?()=>{data.events=data.events.filter(x=>x.id!==event.id);persist();render();}:undefined);
}
function openDay(day:string){
  const tasks=data.tasks.filter(t=>t.dueDate===day);
  const events=data.events.filter(x=>x.date===day);
  const body=`<p class="muted">${escapeHtml(localFormat(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}</p>
  <div class="day-modal-list"><strong>Домашние задания</strong>${tasks.length?tasks.map(t=>`<div class="day-modal-item">${subjectDot(t.subjectId)}${escapeHtml(t.title)} <small>${escapeHtml(taskStatusName(t.status))}</small></div>`).join(''):'<p>На эту дату заданий нет.</p>'}
    <strong>Школьные события</strong>${events.length?events.map(event=>`<div class="day-modal-item">${escapeHtml(event.title)}<small>${escapeHtml(event.type==='test'?'Контрольная':event.type==='quiz'?'Проверочная':'Событие')}</small></div>`).join(''):'<p>Нет событий.</p>'}</div>
  <div class="day-modal-actions"><button class="btn btn-outline" type="button" id="day-new-task">＋ Записать ДЗ на этот день</button><button class="btn btn-outline" type="button" id="day-new-event">＋ Добавить событие</button></div>`;
  createModal('События дня',body,'Закрыть',()=>modal?.close());
  modal?.querySelector('#day-new-event')?.addEventListener('click',()=>{modal?.close();setTimeout(()=>eventModal(undefined,day),0);});
  modal?.querySelector('#day-new-task')?.addEventListener('click',()=>{modal?.close();setTimeout(()=>taskModal(undefined,{dueDate:day}),0);});
}
function changeTaskStatus(task:SchoolTask){
  const next=taskStatusNext(task.status);
  task.status=next;
  task.completedAt=next==='completed'?new Date().toISOString():null;
  persist();render();
  showToast(`Статус: ${taskStatusName(next)}`);
}
function resetTimer(mode:TimerState['mode']=timer.mode){
  timer={mode,running:false,startedAt:null,elapsedSeconds:0,
    totalSeconds:(mode==='focus'?data.settings.focusMinutes:data.settings.breakMinutes)*60,
    taskId:timer.taskId};
  persist();render();
}
function startTimer(){if(timer.running)return;timer.running=true;timer.startedAt=Date.now();persist();render();}
function pauseTimer(){
  if(!timer.running)return;
  timer.elapsedSeconds=currentElapsed();timer.startedAt=null;timer.running=false;persist();render();
}
function sound(){
  if(!data.settings.soundEnabled)return;
  try{
    const audio=new AudioContext();
    const o=audio.createOscillator(),g=audio.createGain();
    o.connect(g);g.connect(audio.destination);o.frequency.value=660;g.gain.value=0.035;
    o.start();o.stop(audio.currentTime+0.18);o.onended=()=>void audio.close();
  }catch{/* Browser may block sound until interaction */ }
}
function finishTimer(){
  const elapsed=Math.min(timer.totalSeconds,currentElapsed());
  if(timer.mode==='focus'&&elapsed>=60){
    const end=new Date();
    data.studySessions.push({id:id(),taskId:timer.taskId,startTime:new Date(end.getTime()-elapsed*1000).toISOString(),
      endTime:end.toISOString(),minutes:Math.max(1,Math.round(elapsed/60))});
    if(data.studySessions.length>20000)data.studySessions=data.studySessions.slice(-20000);
  }
  const oldMode=timer.mode;
  timer={mode:oldMode==='focus'?'break':'focus',running:false,startedAt:null,elapsedSeconds:0,
    totalSeconds:(oldMode==='focus'?data.settings.breakMinutes:data.settings.focusMinutes)*60,taskId:timer.taskId};
  persist();render();sound();
  showToast(oldMode==='focus'?'Занятие завершено. Можно отдохнуть!':'Перерыв окончен. Продолжим?');
}
function tick(){
  if(timer.running&&remainingSeconds()<=0){finishTimer();return;}
  const el=document.getElementById('timer-count');
  if(el){const sec=remainingSeconds();el.textContent=fmtSeconds(sec);
    const circle=document.getElementById('timer-circle');
    circle?.style.setProperty('--timer-progress',`${Math.min(100,sec*100/timer.totalSeconds)}%`);
  }
}
function downloadBackup(){
  const blob=new Blob([JSON.stringify({...data,isDemo:false},null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`smartschool-backup-${now()}.json`;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function restoreFile(file:File){
  if(file.size>1024*1024){showToast('Файл слишком большой (максимум 1 МБ)');return;}
  try {
    const parsed=JSON.parse(await file.text());
    const restored=validateImport(parsed);
    if(!confirm('Заменить все текущие данные данными из файла? Это действие нельзя отменить.'))return;
    data=restored;resetTimer('focus');applyTheme();persist();render();showToast('Резервная копия восстановлена');
  }catch(error){showToast(`Не удалось восстановить: ${error instanceof Error?error.message:'неизвестная ошибка'}`);}
}
document.addEventListener('click',event=>{
  const target=(event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if(!target)return;
  const action=target.dataset.action;
  const idValue=target.dataset.id||'';
  switch(action){
    case 'task-add':taskModal();break;
    case 'task-edit':taskModal(data.tasks.find(t=>t.id===idValue));break;
    case 'task-toggle':{const t=data.tasks.find(t=>t.id===idValue);if(t)changeTaskStatus(t);break;}
    case 'lesson-add':lessonModal(undefined,Number(target.dataset.day)||weekday(new Date()));break;
    case 'lesson-edit':lessonModal(data.lessons.find(t=>t.id===idValue));break;
    case 'lesson-homework':{
      const lesson=data.lessons.find(l=>l.id===idValue);
      if(lesson) taskModal(undefined,{
        subjectId:lesson.subjectId,
        dueDate:nextLessonDate(lesson.subjectId,data.lessons,now())??dateShift(now(),1)
      });
      break;
    }
    case 'subject-add':subjectModal();break;
    case 'subject-edit':subjectModal(data.subjects.find(s=>s.id===idValue));break;
    case 'event-add':eventModal();break;
    case 'filter':taskFilter=target.dataset.filter||'all';render();break;
    case 'cal-prev':calMonth=new Date(calMonth.getFullYear(),calMonth.getMonth()-1,1);render();break;
    case 'cal-next':calMonth=new Date(calMonth.getFullYear(),calMonth.getMonth()+1,1);render();break;
    case 'cal-today':calMonth=new Date();render();break;
    case 'calendar-day':openDay(target.dataset.date||now());break;
    case 'timer-mode':if(!timer.running)resetTimer(target.dataset.mode==='break'?'break':'focus');else showToast('Сначала останови таймер');break;
    case 'timer-start':startTimer();break;
    case 'timer-pause':pauseTimer();break;
    case 'timer-reset':resetTimer();break;
    case 'timer-finish':finishTimer();break;
    case 'export':downloadBackup();break;
    case 'import':document.getElementById('import-file')?.click();break;
    case 'demo-load':
      if(confirm('Заменить текущие данные демонстрационными? Сначала можно скачать резервную копию.')){
        data=demoData();timer=defaultTimer();persist();render();showToast('Примеры загружены');
      }break;
    case 'clear-demo':
      if(confirm('Удалить примеры и начать с чистого планировщика?')){
        data=defaultData();timer=defaultTimer();persist();render();showToast('Теперь можно добавлять свои данные');
      }break;
    case 'reset-all':
      if(confirm('Удалить ВСЕ задания, уроки, события и статистику? Это необратимо.')){
        data=defaultData();timer=defaultTimer();persist();render();showToast('Данные удалены');
      }break;
  }
});
document.addEventListener('input',event=>{
  if((event.target as HTMLElement).id==='task-search'){
    const input=event.target as HTMLInputElement;
    taskSearch=input.value;
    const start=input.selectionStart;
    render();
    const newInput=document.getElementById('task-search') as HTMLInputElement|null;
    newInput?.focus();newInput?.setSelectionRange(start,start);
  }
});
document.addEventListener('change',event=>{
  const input=event.target as HTMLInputElement;
  if(input.id==='import-file' && input.files?.[0])void restoreFile(input.files[0]);
  if(input.id==='timer-task'){timer.taskId=input.value||null;persist();}
});
document.addEventListener('submit',event=>{
  const target=event.target as HTMLFormElement;
  if(target.id!=='settings-form')return;
  event.preventDefault();
  const fd=new FormData(target);
  data.settings.displayName=String(fd.get('displayName')||'Вероника').trim().slice(0,40)||'Вероника';
  data.settings.theme=fd.get('theme')==='dark'?'dark':'light';
  data.settings.dailyStudyLimitMinutes=Number(fd.get('dailyStudyLimitMinutes'));
  data.settings.focusMinutes=Number(fd.get('focusMinutes'));
  data.settings.breakMinutes=Number(fd.get('breakMinutes'));
  data.settings.soundEnabled=fd.has('soundEnabled');
  if(!timer.running&&timer.elapsedSeconds===0){
    timer.totalSeconds=(timer.mode==='focus'?data.settings.focusMinutes:data.settings.breakMinutes)*60;
  }
  applyTheme();persist();render();showToast('Настройки сохранены');
});
void init();
