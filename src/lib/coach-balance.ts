import type {AppState, Task} from './domain/types';
import {taskCompletion} from './progress';
import {isCarriedTask, taskExpirationDay} from './task-lifetime';
import {dateChange, planDuration} from './task-week';
import {secondsByDay, sessionSeconds} from './timing';
import {formatDay} from './ui';
import {addCalendarDays} from './yks-countdown';

type Work = {task: Task; minutes: number; carried: boolean; fixed: boolean};
export type BalanceDay = {
  date: string; target: number | null; capacity: number | null; rest: boolean;
  minutes: number; count: number; unknown: number; items: Work[];
};
export type BalanceSuggestion = {
  task: Task; date: string; minutes: number; reason: string;
  source: BalanceDay; destination: BalanceDay; reviewKey: string;
};

const priority = {low:0, normal:1, high:2};
const shortDay = (date: string) => formatDay(date, {day:'numeric', month:'short'});

function daysAhead(state: AppState, today: string, remainingMinutes: number | null): BalanceDay[] {
  const rest = new Set(state.day_marks.filter(mark => mark.kind === 'rest').map(mark => mark.mark_date));
  const plans = new Map<string, AppState['day_plans'][number]>();
  for (const plan of state.day_plans) {
    if (plan.version > (plans.get(plan.plan_date)?.version ?? 0)) plans.set(plan.plan_date, plan);
  }
  return Array.from({length:7}, (_,i) => {
    const date = addCalendarDays(today,i)!;
    const weekday = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const target = plans.get(date)?.target_minutes ?? state.settings?.weekday_targets[weekday] ??
      state.settings?.daily_target_minutes ?? null;
    let capacity = target;
    if (i === 0 && target !== 0) {
      if (remainingMinutes !== null && Number.isFinite(remainingMinutes)) {
        capacity = Math.max(0, Math.floor(Math.min(remainingMinutes, target ?? Infinity)));
      } else if (capacity !== null) {
        const worked = secondsByDay(state, state.settings?.timezone, Date.parse(state.server_now))[today] ?? 0;
        capacity = Math.max(0, Math.ceil(capacity - worked / 60));
      }
    }
    if (rest.has(date)) capacity = 0;
    return {date, target, capacity, rest:rest.has(date), minutes:0, count:0, unknown:0, items:[]};
  });
}

function collectWork(state: AppState, today: string, days: BalanceDay[]) {
  const profile = state.education?.profile;
  const courses = new Set(state.education?.courses.filter(course => !course.archived &&
    (course.context === 'yks' ? profile?.yks_goal !== false : course.term_id === profile?.active_term_id &&
      !state.education?.terms.some(term => term.id === course.term_id && term.archived))).map(course => course.id));
  const active = new Set<string>();
  const recorded = new Map<string,number>();
  for (const session of state.sessions) {
    if (!session.task_id) continue;
    if (session.status !== 'finished') active.add(session.task_id);
    recorded.set(session.task_id,(recorded.get(session.task_id) ?? 0) + sessionSeconds(session,Date.parse(state.server_now)));
  }
  const byDate = new Map(days.map(day => [day.date,day]));
  for (const task of state.tasks) {
    if (task.progress >= 1 || (task.course_id && !courses.has(task.course_id)) ||
        (profile?.yks_goal === false && (task.exam || task.topic_id))) continue;
    const carried = isCarriedTask(task,today);
    const day = byDate.get(carried ? today : task.plan_date);
    if (!day) continue;
    const progress = taskCompletion(task);
    if (progress >= 1) continue;
    // Steps and recorded time may reflect the same work. Count only the larger
    // credit, and don't infer a completion when a timer exceeds the plan.
    const planned = task.planned_minutes * 60;
    const left = Math.min(Math.round(planned * (1 - progress)), planned - (recorded.get(task.id) ?? 0));
    const minutes = Math.max(0,Math.ceil(left / 60));
    const fixed = !minutes || active.has(task.id) || task.study_type === 'Aralıklı tekrar' ||
      (task.study_type === 'Tekrar' && Boolean(task.topic_id));
    day.count++;
    day.minutes += minutes;
    if (!minutes) day.unknown++;
    day.items.push({task, minutes, carried, fixed});
  }
}

export function coachBalance(state: AppState, today: string, remainingMinutes: number | null) {
  const suggestions: BalanceSuggestion[] = [];
  const days: BalanceDay[] = [];
  if (!state.configured || !state.authenticated || state.education?.profile?.modules.tasks === false ||
      !addCalendarDays(today,0)) return {days,suggestions};
  days.push(...daysAhead(state,today,remainingMinutes));
  collectWork(state,today,days);

  // Reserve incoming work. Capacity released by a suggestion cannot be used
  // elsewhere until the student has actually approved that move.
  const reserved = new Map<string,number>();
  const free = (day: BalanceDay) => (day.capacity ?? 0) - day.minutes - (reserved.get(day.date) ?? 0);
  for (const source of days) {
    let overflow = source.capacity === null ? 0 : source.minutes - source.capacity;
    const candidates = source.items.filter(item => !item.fixed).sort((a,b) =>
      priority[a.task.priority] - priority[b.task.priority] ||
      Number(a.carried) - Number(b.carried) ||
      Number(a.task.progress > 0) - Number(b.task.progress > 0) ||
      Math.abs(a.minutes - overflow) - Math.abs(b.minutes - overflow) || b.task.position - a.task.position);
    for (const {task,minutes,carried} of candidates) {
      const keepToday = carried && source.capacity !== null && source.minutes <= source.capacity && !source.unknown;
      if (!keepToday && overflow <= 0) continue;
      const destination = keepToday ? source : days.filter(day => day !== source && !day.rest &&
        !day.unknown && free(day) >= minutes &&
        // Don't move work across a scheduled session on the same topic.
        (!task.topic_id || !days.some(other => other !== source &&
          (other.date > source.date ? other.date <= day.date : other.date >= day.date) &&
          other.items.some(item => item.task.topic_id === task.topic_id))))
        .sort((a,b) => task.priority === 'high' ? a.date.localeCompare(b.date) :
          (free(b) - free(a)) || a.date.localeCompare(b.date))[0];
      if (!destination) continue;
      const reason = keepToday
        ? 'Bu görev ' + shortDay(taskExpirationDay(task)) + ' tarihinde silinir. Bugünkü süre hedefine sığıyor.'
        : (source.rest ? shortDay(source.date) + ' dinlenme günün.' :
          shortDay(source.date) + ' planı süre hedefini ' + planDuration(source.minutes - source.capacity!) + ' aşıyor.') +
          ' ' + shortDay(destination.date) + ' planında ' + planDuration(destination.capacity! - destination.minutes) + ' boşluk var.';
      const reviewKey = JSON.stringify([today,task.id,task.revision,task.plan_date,minutes,source.date,
        source.minutes,source.capacity,source.rest,destination.date,destination.minutes,destination.capacity]);
      suggestions.push({task,date:destination.date,source,destination,minutes,reason,reviewKey});
      if (!keepToday) {
        overflow -= minutes;
        reserved.set(destination.date,(reserved.get(destination.date) ?? 0) + minutes);
      }
    }
  }
  return {days,suggestions};
}

export function balanceMovePayload(state: AppState, today: string, remainingMinutes: number | null, reviewKey: string) {
  const match = coachBalance(state,today,remainingMinutes).suggestions.find(item => item.reviewKey === reviewKey);
  if (!match) return null;
  const change = dateChange(match.task,match.date,state.tasks);
  return change.plan_date ? {id:match.task.id,expected_revision:match.task.revision,...change} : null;
}
