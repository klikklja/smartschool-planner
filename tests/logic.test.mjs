import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateKey,dateShift,daysUntil,validDay,priority,rankedTasks,planTasks,
  lessonConflict,nextLessonDate,defaultData,validateImport,getStats,demoData
} from '../public/assets/logic.js';

const task=(id,dueDate,difficulty='medium',estimatedMinutes=25,status='not_started')=>({
  id,subjectId:'math',title:'Задание',description:'',dueDate,difficulty,estimatedMinutes,status,
  createdAt:'2026-11-17T09:00:00.000Z',completedAt:status==='completed'?'2026-11-18T09:00:00.000Z':null
});
test('даты через границу месяца и года',()=>{
  assert.equal(dateShift('2026-12-31',1),'2027-01-01');
  assert.equal(daysUntil('2027-01-01','2026-12-31'),1);
  assert.equal(daysUntil('2026-03-30','2026-03-29'),1);
  assert.equal(validDay('2026-02-30'),false);
  assert.equal(validDay('2028-02-29'),true);
});
test('алгоритм приоритетов воспроизводим',()=>{
  const p=priority(task('a','2026-11-20','medium',40),'2026-11-19');
  assert.equal(p.score,7);
  assert.ok(p.reasons.includes('Сдать завтра'));
  assert.equal(priority(task('b','2026-11-18','hard',50),'2026-11-19').score,10);
});
test('завершённые задания исключаются из плана, просроченные учитываются',()=>{
  const tasks=[task('a','2026-11-20'),task('b','2026-11-18'),task('c','2026-11-19','hard',60,'completed')];
  assert.deepEqual(rankedTasks(tasks,'2026-11-19').map(t=>t.id),['b','a']);
});
test('нельзя незаметно перенести сроки',()=>{
  const tasks=[task('a','2026-11-19','hard',60),task('b','2026-11-20','easy',30)];
  const snapshot=JSON.stringify(tasks);
  const plan=planTasks(tasks,'2026-11-19',70);
  assert.equal(plan.minutes,60);
  assert.equal(plan.remaining.length,1);
  assert.equal(JSON.stringify(tasks),snapshot);
});
test('в расписании ловим реальные пересечения',()=>{
  const base={id:'l1',subjectId:'s',weekday:1,startTime:'08:30',endTime:'09:15'};
  assert.equal(lessonConflict({id:'l2',subjectId:'s',weekday:1,startTime:'09:00',endTime:'09:30'},[base]),true);
  assert.equal(lessonConflict({id:'l2',subjectId:'s',weekday:1,startTime:'09:15',endTime:'10:00'},[base]),false);
  assert.equal(lessonConflict({id:'l2',subjectId:'s',weekday:2,startTime:'08:30',endTime:'09:15'},[base]),false);
});
test('новое домашнее задание: ближайший следующий урок по предмету',()=>{
  const lessons = [
    {id:'l1',subjectId:'math',weekday:1,startTime:'08:30',endTime:'09:15'},
    {id:'l2',subjectId:'math',weekday:4,startTime:'10:25',endTime:'11:10'},
    {id:'l3',subjectId:'history',weekday:5,startTime:'08:30',endTime:'09:15'}
  ];
  assert.equal(nextLessonDate('math', lessons, '2026-11-19'), '2026-11-23'); // Чт -> Пн
  assert.equal(nextLessonDate('math', lessons, '2026-11-23'), '2026-11-26'); // Пн -> Чт (не сегодня)
  assert.equal(nextLessonDate('history', lessons, '2026-11-19'), '2026-11-20');
  assert.equal(nextLessonDate('history', lessons, '2026-11-20'), '2026-11-27');
  assert.equal(nextLessonDate('math', lessons, '2026-12-31'), '2027-01-04');
  assert.equal(nextLessonDate('no-subject', lessons, '2026-11-19'), null);
  assert.equal(nextLessonDate('math', lessons, '2026-02-30'), null);
});
test('импорт: проверка корректности структуры и даты',()=>{
  const data=demoData('2026-11-19');
  assert.equal(validateImport(data).isDemo,false);
  assert.throws(()=>validateImport({...data,schemaVersion:100}),/верс/);
  assert.throws(()=>validateImport({...data,tasks:[{...data.tasks[0],dueDate:'2026-02-30'}]}),/дат/);
  assert.throws(()=>validateImport({...data,subjects:[...data.subjects,{...data.subjects[0]}]}),/идентификатор/);
});
test('статистика не выдумывает задания и учебные минуты',()=>{
  const data=defaultData();
  assert.equal(getStats(data,'2026-11-19').percent,0);
  data.tasks.push(task('t','2026-11-19','easy',20,'completed'));
  data.studySessions.push({id:'s',taskId:'t',startTime:'2026-11-19T10:00:00.000Z',endTime:'2026-11-19T10:25:00.000Z',minutes:25});
  const stats=getStats(data,'2026-11-19');
  assert.equal(stats.completed,1);
  assert.equal(stats.minutes,25);
  assert.equal(stats.percent,100);
});
