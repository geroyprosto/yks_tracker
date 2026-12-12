import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyState, type DayPlan, type Task} from '../src/lib/domain/types';
import {dateChange, planDuration, weekOf} from '../src/lib/task-week';

const today = '2027-01-01';
function task(date: string, patch: Partial<Task> = {}): Task {
  return {id: 'item', title: 'Test', plan_date: date, subject: null, exam: null, topic_id: null,
    planned_minutes: 50, progress: 0, priority: 'normal', position: 0, steps: [], resource: '',
    completion_criteria: '', difficulty: 'medium', weight_override: null, notes: '', study_type: 'Tekrar',
    revision: 1, created_at: today, updated_at: today, ...patch};
}
const plan: DayPlan = {id:'plan', plan_date:today, version:1, target_minutes:90, task_share:0.7,
  difficulty_factors:{easy:1, medium:1.25, hard:1.5}, snapshot:[], changed_at:today};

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
