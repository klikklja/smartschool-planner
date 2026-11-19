export type Difficulty = 'easy' | 'medium' | 'hard';
export type TaskStatus = 'not_started' | 'in_progress' | 'completed';
export type EventType = 'test' | 'quiz' | 'other';

export interface Subject {
  id: string;
  name: string;
  color: string;
}
export interface Lesson {
  id: string;
  subjectId: string;
  weekday: number;
  startTime: string;
  endTime: string;
}
export interface SchoolTask {
  id: string;
  subjectId: string;
  title: string;
  description: string;
  dueDate: string;
  difficulty: Difficulty;
  estimatedMinutes: number;
  status: TaskStatus;
  createdAt: string;
  completedAt: string | null;
}
export interface SchoolEvent {
  id: string;
  subjectId: string;
  title: string;
  date: string;
  type: EventType;
  notes: string;
}
export interface StudySession {
  id: string;
  taskId: string | null;
  startTime: string;
  endTime: string;
  minutes: number;
}
export interface Settings {
  displayName: string;
  theme: 'light' | 'dark';
  dailyStudyLimitMinutes: number;
  focusMinutes: number;
  breakMinutes: number;
  soundEnabled: boolean;
}
export interface AppData {
  schemaVersion: 1;
  isDemo: boolean;
  subjects: Subject[];
  lessons: Lesson[];
  tasks: SchoolTask[];
  events: SchoolEvent[];
  studySessions: StudySession[];
  settings: Settings;
}
export interface Priority {
  score: number;
  reasons: string[];
  daysLeft: number;
}
export function dateKey(date: Date): string {
  const y = date.getFullYear();
  return `${y}-${String(date.getMonth() + 1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function dateShift(key: string, delta: number): string {
  const [year, month, day] = key.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + delta));
  return shifted.toISOString().slice(0, 10);
}
export function daysUntil(due: string, today: string): number {
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${due}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((b - a)/86400000);
}
export function validDay(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [year,month,day] = key.split('-').map(Number);
  const test = new Date(Date.UTC(year,month-1,day));
  return test.getUTCFullYear() === year && test.getUTCMonth() + 1 === month && test.getUTCDate() === day;
}
export function priority(task: SchoolTask, today: string): Priority {
  const daysLeft = daysUntil(task.dueDate, today);
  const reasons: string[] = [];
  let score = 0;
  if (daysLeft < 0) { score += 5; reasons.push('Срок уже прошёл'); }
  else if (daysLeft === 0) { score += 5; reasons.push('Сдать сегодня'); }
  else if (daysLeft === 1) { score += 4; reasons.push('Сдать завтра'); }
  else if (daysLeft === 2) { score += 2; reasons.push('Сдать через два дня'); }
  score += { easy: 1, medium: 2, hard: 3 }[task.difficulty];
  reasons.push({ easy: 'Лёгкая задача', medium: 'Средняя сложность', hard: 'Сложная задача' }[task.difficulty]);
  if (task.estimatedMinutes > 45) { score += 2; reasons.push('Понадобится много времени'); }
  else if (task.estimatedMinutes >= 20) { score += 1; }
  return { score, reasons, daysLeft };
}
export function rankedTasks(tasks: SchoolTask[], today: string): SchoolTask[] {
  return tasks.filter(t => t.status !== 'completed').sort((a,b) =>
    priority(b,today).score - priority(a,today).score ||
    a.dueDate.localeCompare(b.dueDate) ||
    a.id.localeCompare(b.id)
  );
}
export function planTasks(tasks: SchoolTask[], today: string, limit: number) {
  const ordered = rankedTasks(tasks, today);
  const selected: SchoolTask[] = [];
  const remaining: SchoolTask[] = [];
  let minutes = 0;
  for (const t of ordered) {
    if (minutes + t.estimatedMinutes <= limit) {
      selected.push(t); minutes += t.estimatedMinutes;
    } else remaining.push(t);
  }
  return { selected, remaining, minutes, totalMinutes: ordered.reduce((sum,t)=>sum+t.estimatedMinutes,0) };
}
export function getStats(data: AppData, today: string) {
  const completed = data.tasks.filter(t => t.status === 'completed');
  const active = data.tasks.filter(t => t.status !== 'completed');
  const onTime = completed.filter(t => t.completedAt && dateKey(new Date(t.completedAt)) <= t.dueDate).length;
  const minutes = data.studySessions.reduce((a,s)=>a+s.minutes,0);
  const lastSeven = Array.from({length:7},(_,i)=>{
    const day=dateShift(today, i-6);
    return {
      date: day,
      completed: completed.filter(t => t.completedAt && dateKey(new Date(t.completedAt)) === day).length,
      minutes: data.studySessions.filter(s=>dateKey(new Date(s.endTime))===day).reduce((sum,s)=>sum+s.minutes,0),
    };
  });
  return {
    total: data.tasks.length,
    completed: completed.length,
    active: active.length,
    overdue: active.filter(t=>t.dueDate < today).length,
    onTime,
    percent: data.tasks.length ? Math.round(completed.length * 100 / data.tasks.length) : 0,
    minutes,
    lastSeven
  };
}
/** Дата ближайшего следующего урока по предмету, начиная с завтрашнего дня.
 * Не меняет расписание и позволяет вручную скорректировать предложенный срок ДЗ. */
export function nextLessonDate(subjectId: string, lessons: Lesson[], today: string): string | null {
  if (!subjectId || !validDay(today)) return null;
  const weekdays = new Set(lessons.filter(l => l.subjectId === subjectId).map(l => l.weekday));
  for (let shift = 1; shift <= 7; shift++) {
    const candidate = dateShift(today, shift);
    const day = new Date(`${candidate}T12:00:00Z`).getUTCDay() || 7;
    if (weekdays.has(day)) return candidate;
  }
  return null;
}
export function lessonConflict(candidate: Lesson, lessons: Lesson[]): boolean {
  return lessons.some(lesson => lesson.id !== candidate.id && lesson.weekday === candidate.weekday &&
     candidate.startTime < lesson.endTime && candidate.endTime > lesson.startTime);
}
export function defaultData(): AppData {
  return { schemaVersion:1, isDemo:false, subjects:[
    {id:'mat',name:'Математика',color:'#7869e9'},
    {id:'rus',name:'Русский язык',color:'#ed9672'},
    {id:'lit',name:'Литература',color:'#c17eb1'},
    {id:'his',name:'История',color:'#4b9a98'},
    {id:'eng',name:'Английский язык',color:'#e8b250'},
    {id:'geo',name:'География',color:'#77a8a2'},
    {id:'bio',name:'Биология',color:'#7bad79'},
    {id:'phy',name:'Физика',color:'#7286bd'},
    {id:'inf',name:'Информатика',color:'#669dda'},
    {id:'art',name:'ИЗО и технология',color:'#cd7e6c'},
    {id:'pe',name:'Физкультура',color:'#9ca35a'}
  ], lessons:[], tasks:[], events:[], studySessions:[],
    settings:{ displayName:'Вероника',theme:'light',dailyStudyLimitMinutes:120,focusMinutes:25,breakMinutes:5,soundEnabled:false } };
}
export function validateImport(raw: unknown): AppData {
  if (!raw || typeof raw !== 'object') throw Error('Файл не содержит данных планировщика');
  const src = raw as Record<string,unknown>;
  if (src.schemaVersion !== 1) throw Error('Неподдерживаемая версия резервной копии');
  const array = (key: string, max: number) => {
    if (!Array.isArray(src[key]) || (src[key] as unknown[]).length > max) throw Error(`Неверный раздел ${key}`);
    return src[key] as Record<string,unknown>[];
  };
  const string = (v: unknown,max=500):string => {
    if (typeof v !== 'string' || v.length > max) throw Error('Некорректное текстовое поле');
    return v;
  };
  const num = (v:unknown,min:number,max:number):number => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v<min || v>max) throw Error('Некорректное числовое поле');
    return v;
  };
  const day = (v:unknown) => {const key=string(v,10); if(!validDay(key))throw Error('Некорректная дата'); return key;};
  const iso = (v:unknown):string => {const value=string(v,40);if(!Number.isFinite(Date.parse(value)))throw Error('Некорректное время');return value;};
  const choice = <T extends string>(v:unknown,choices:readonly T[]):T=>{
    if (!choices.includes(v as T)) throw Error('Некорректное значение');
    return v as T;
  };
  const color=(v:unknown):string=>{const c=string(v,7);if(!/^#[0-9a-f]{6}$/i.test(c))throw Error('Некорректный цвет предмета');return c;};
  const hhmm=(v:unknown):string=>{const t=string(v,5);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))throw Error('Некорректное время урока');return t;};
  const subjects:Subject[] = array('subjects',100).map(o=>({
    id:string(o.id,60), name:string(o.name,60),color:color(o.color)
  }));
  const lessons:Lesson[] = array('lessons',500).map(o=>({
    id:string(o.id,60),subjectId:string(o.subjectId,60),weekday:num(o.weekday,1,7),
    startTime:hhmm(o.startTime),endTime:hhmm(o.endTime)
  }));
  const tasks:SchoolTask[] = array('tasks',4000).map(o=>({
    id:string(o.id,60),subjectId:string(o.subjectId,60),title:string(o.title,160),
    description:string(o.description,1200),dueDate:day(o.dueDate),
    difficulty:choice(o.difficulty,['easy','medium','hard'] as const),
    estimatedMinutes:num(o.estimatedMinutes,5,360),
    status:choice(o.status,['not_started','in_progress','completed'] as const),
    createdAt:iso(o.createdAt), completedAt:o.completedAt === null ? null:iso(o.completedAt)
  }));
  const events:SchoolEvent[] = array('events',1000).map(o=>({
    id:string(o.id,60),subjectId:string(o.subjectId,60),title:string(o.title,160),
    date:day(o.date),type:choice(o.type,['test','quiz','other'] as const),
    notes:string(o.notes,1200)
  }));
  const studySessions:StudySession[] = array('studySessions',20000).map(o=>({
    id:string(o.id,60),taskId:o.taskId===null?null:string(o.taskId,60),
    startTime:iso(o.startTime),endTime:iso(o.endTime),minutes:num(o.minutes,1,360)
  }));
  if (!src.settings || typeof src.settings !== 'object') throw Error('Нет настроек');
  const so=src.settings as Record<string,unknown>;
  const settings:Settings = {
    displayName:string(so.displayName,40),theme:choice(so.theme,['light','dark'] as const),
    dailyStudyLimitMinutes:num(so.dailyStudyLimitMinutes,15,600),
    focusMinutes:num(so.focusMinutes,5,180),
    breakMinutes:num(so.breakMinutes,1,60),
    soundEnabled:typeof so.soundEnabled === 'boolean' ? so.soundEnabled : false
  };
  const ids = [...subjects,...lessons,...tasks,...events,...studySessions].map(x=>x.id);
  if(new Set(ids).size!==ids.length)throw Error('В файле повторяются идентификаторы');
  if(tasks.some(t=>t.status==='completed' && t.completedAt===null))throw Error('Нет даты выполнения');
  return {schemaVersion:1,isDemo:false,subjects,lessons,tasks,events,studySessions,settings};
}
export function demoData(today = dateKey(new Date())):AppData {
  const data=defaultData();
  data.isDemo=true;
  data.settings.displayName='Вероника';
  data.subjects=[
    {id:'mat',name:'Математика',color:'#7869e9'},
    {id:'ru',name:'Русский язык',color:'#ed9672'},
    {id:'hist',name:'История',color:'#4b9a98'},
    {id:'en',name:'Английский язык',color:'#e8b250'},
    {id:'bio',name:'Биология',color:'#7bad79'},
    {id:'inf',name:'Информатика',color:'#669dda'},
  ];
  const presets=[['mat','08:30','09:15'],['ru','09:25','10:10'],['hist','10:25','11:10'],['en','11:20','12:05'],['bio','12:20','13:05'],['inf','13:15','14:00']];
  for(let d=1;d<=5;d++)for(let i=0;i<5;i++){
    const p=presets[(i+d-1)%presets.length];
    data.lessons.push({id:`lesson-${d}-${i}`,subjectId:p[0],weekday:d,startTime:p[1],endTime:p[2]});
  }
  const task = (id:string,sub:string,title:string,plus:number,minutes:number,difficulty:Difficulty,status:TaskStatus='not_started',doneDays=0):SchoolTask=>({
    id,subjectId:sub,title,description:'',dueDate:dateShift(today,plus),estimatedMinutes:minutes,difficulty,status,
    createdAt:new Date().toISOString(),
    completedAt:status==='completed'?new Date(Date.now()+doneDays*86400000).toISOString():null
  });
  data.tasks=[
    task('t1','mat','Решить № 145–147',1,40,'hard'),
    task('t2','hist','Повторить параграф 12',0,25,'medium'),
    task('t3','en','Выучить 15 новых слов',2,20,'easy'),
    task('t4','ru','Написать упражнение 86',1,35,'medium','in_progress'),
    task('t5','bio','Подготовить рассказ о клетке',3,50,'hard'),
    task('t6','inf','Сделать практическую работу',-1,30,'medium','completed',-1),
    task('t7','en','Прочитать текст на английском',-2,20,'easy','completed',-2)
  ];
  data.events=[{id:'ev1',subjectId:'mat',title:'Контрольная по математике',date:dateShift(today,2),type:'test',notes:'Повторить дроби и уравнения'}];
  data.studySessions=[{id:'s1',taskId:'t6',startTime:new Date(Date.now()-86400000-25*60000).toISOString(),endTime:new Date(Date.now()-86400000).toISOString(),minutes:25}];
  return data;
}
