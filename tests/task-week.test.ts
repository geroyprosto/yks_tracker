import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyState, type DayPlan, type Task} from '../src/lib/domain/types';
import {dateChange, planDuration, weekOf} from '../src/lib/task-week';
import {dailyTasks, planTitleType, taskCountLabel} from '../src/lib/daily-tasks';

const today = '2027-01-01';
function task(date: string, patch: Partial<Task> = {}): Task {
  return {id: 'item', title: 'Test', plan_date: date, subject: null, exam: null, topic_id: null,
    planned_minutes: 50, progress: 0, priority: 'normal', position: 0, steps: [], resource: '',
    completion_criteria: '', difficulty: 'medium', weight_override: null, notes: '', study_type: 'Tekrar',
    revision: 1, created_at: today, updated_at: today, ...patch};
}
const plan: DayPlan = {id:'plan', plan_date:today, version:1, target_minutes:90, task_share:0.7,
  difficulty_factors:{easy:1, medium:1.25, hard:1.5}, snapshot:[], changed_at:today};

test('count only main tasks and keep review minutes and identities', () => {
  const tasks = [task(today,{id:'lesson',study_type:'Konu anlatımı',planned_minutes:90}),
    task(today,{id:'review',study_type:'Aralıklı tekrar',planned_minutes:20,progress:1}),
    task(today,{id:'anki',planned_minutes:5})];
  const {main,reviews}=dailyTasks(tasks,today,today);
  assert.deepEqual(main.map(t=>t.id),['lesson']);
  assert.equal(taskCountLabel(tasks),'1 görev · 2 alt görev');
  assert.deepEqual(reviews.map(t=>t.id).sort(),['anki','review']);
  const day=weekOf(today,today,{...emptyState(),tasks})!.selectedDay;
  assert.equal(day.total,1);
  assert.equal(day.done,0);
  assert.equal(day.minutes,115);
});

test('never stack carried lessons, retain access to excess tasks, preserve today and ignore expired work', () => {
  const previous = (id:string, changes:Partial<Task>={}) => task('2026-12-31',
    {id,priority:'high',study_type:'Konu anlatımı',position:1,...changes});
  const tasks = [previous('a'),previous('b',{progress:0.3}),previous('analysis',{study_type:'Yanlış analizi'}),
    previous('expired',{priority:'normal'}),previous('done',{progress:1,updated_at:'2026-12-31'})];
  const plan=dailyTasks(tasks,today,today);
  assert.deepEqual(plan.main.map(t=>t.id),['b','analysis']);
  assert.deepEqual(plan.earlier.map(t=>t.id),['a']);
  const finished=tasks.map(t=>t.id==='b'?{...t,progress:1,updated_at:'2026-12-31T21:15:00Z'}:t);
  assert.deepEqual(dailyTasks(finished,today,today).main.map(t=>t.id),['analysis']);
  const old=previous('template',{title:'09.45–10.30 AYT Matematik — Esas ölçü',study_type:'Soru çözümü'});
  assert.deepEqual(dailyTasks([old],today,today).earlier,[old]);
  const scheduled = task(today,{id:'today',study_type:'Konu anlatımı'});
  assert.deepEqual(dailyTasks([...tasks,scheduled],today,today).main.map(t=>t.id),['today','analysis']);
  assert.equal(dailyTasks([...tasks,...Array.from({length:4},()=>task(today))],today,today).main.length,5);
  assert.equal(planTitleType('15:15–16:00 | Konu anlatımı + öğretici örnek | Yazım kuralları'),'Konu anlatımı');
  assert.equal(planTitleType('16:30–17:00 | Konu anlatımı | DNA–RNA'),'Konu anlatımı');
  assert.equal(planTitleType('09:00 | Soru çözümü | Anlatım sonrası'),'Soru çözümü');
  assert.equal(planTitleType('Anlatım sonrası soru çözümü'),undefined);
});

test('weekly plan totals use the original day once and respect expiry, completion and latest target', () => {
  const state = emptyState(true);
  state.day_plans = [{...plan, version: 3, target_minutes: 0}, plan];
  state.tasks = [task('2026-12-30', {priority:'high'}), task('2026-12-29', {priority:'high'}),
    task('2026-12-28', {progress:1}), task('2026-12-31'), task(today, {planned_minutes:0}),
    task('2027-01-03', {progress:0.5}), task('2027-01-04')];
  const {days, selectedDay, minutes} = weekOf(today, today, state)!;
  assert.equal(days.length, 7);
  assert.equal(days[0].date, '2026-12-28');
  assert.equal(days[6].date, '2027-01-03');
  assert.deepEqual(days.map(d => d.total), [1,0,1,0,1,0,1]);
  assert.equal(days[0].done, 1);
  assert.equal(days[6].done, 0);
  assert.equal(selectedDay.target, 0);
  assert.equal(minutes, 150);
  assert.equal(planDuration(minutes), '2 sa 30 dk');
  assert.equal(planDuration(60), '1 sa');
  assert.equal(planDuration(0), '0 dk');
});

test('pending date inputs do not produce invalid calendar days', () => {
  for (const date of ['', '2026-02-29', '0001-01-01', '2027-13-01', '10000-01-01']) {
    assert.equal(weekOf(date, today, emptyState()), null);
  }
  assert.equal(weekOf('2028-02-29', today, emptyState())!.days[1].date, '2028-02-29');
});

test('only open or explicitly reopened tasks are appended, with no progress changes', () => {
  const tasks = [task(today, {position:9}), task('2027-01-02', {position:3})];
  assert.deepEqual(dateChange(tasks[0], today, tasks), {});
  assert.deepEqual(dateChange(task(today, {progress:1}), '2027-01-02', tasks), {});
  assert.deepEqual(dateChange(task('2026-12-20', {progress:1}), today, tasks, true), {plan_date:today, position:10});
  assert.deepEqual(dateChange(tasks[0], '2027-01-02', tasks), {plan_date:'2027-01-02', position:4});
  assert.deepEqual(dateChange(tasks[0], '2027-01-03', tasks), {plan_date:'2027-01-03', position:0});
});
