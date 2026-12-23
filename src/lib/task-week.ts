import type {AppState, Task} from './domain/types';
import {isRetainedTask} from './task-lifetime';
import {isReviewStep} from './daily-tasks';
import {addCalendarDays} from './yks-countdown';

export const firstPlanDay = '0100-01-04';
export const lastPlanDay = '9999-12-26';

export function weekOf(selected: string, today: string, state: Pick<AppState, 'tasks' | 'settings' | 'day_plans'>) {
  const index = (new Date(selected + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const start = addCalendarDays(selected, -index);
  if (!start || selected < firstPlanDay || selected > lastPlanDay) return null;
  const days = Array.from({length: 7}, (_, i) => ({
    date: addCalendarDays(start, i)!,
    target: state.settings?.weekday_targets[i] ?? state.settings?.daily_target_minutes ?? null,
    version: 0, minutes: 0, total: 0, done: 0,
  }));
  const byDate = new Map(days.map(day => [day.date, day]));
  for (const plan of state.day_plans) {
    const day = byDate.get(plan.plan_date);
    if (day && plan.version > day.version) {
      day.version = plan.version;
      day.target = plan.target_minutes;
    }
  }
  // Count a carried task only on its original plan date, even across a week boundary.
  for (const task of state.tasks) {
    const day = byDate.get(task.plan_date);
    if (!day || !isRetainedTask(task, today)) continue;
    if (!isReviewStep(task)) {
      day.total++;
      if (task.progress === 1) day.done++;
    }
    day.minutes += task.planned_minutes;
  }
  return {days, selectedDay: days[index], minutes: days.reduce((sum, d) => sum + d.minutes, 0)};
}

export function dateChange(task: Task, date: string, tasks: Task[], reopening = false) {
  if (date === task.plan_date || (task.progress === 1 && !reopening)) return {};
  const position = tasks.reduce((last, item) =>
    item.plan_date === date ? Math.max(last, item.position) : last, -1) + 1;
  return {plan_date: date, position: Math.min(100000, position)};
}

export function planDuration(minutes: number) {
  if (minutes < 60) return minutes + ' dk';
  return Math.floor(minutes / 60) + ' sa' + (minutes % 60 ? ' ' + minutes % 60 + ' dk' : '');
}
