import type {AppState, Task, Topic} from './domain/types';
import {isRetainedTask} from './task-lifetime';
import {weekOf} from './task-week';
import {addCalendarDays} from './yks-countdown';

export const reviewMinutes = 20;
export type ReviewSuggestion = {
  topic: Topic;
  earliest: string;
  reason: 'bookmark' | 'first' | 'repeat';
  slot?: {date: string; minutes: number; target: number};
};
export type PlannedReview = {topic: Topic; task: Task; count: number};

function isReview(task: Pick<Task, 'study_type'>) {
  return task.study_type === 'Tekrar' || task.study_type === 'Aralıklı tekrar';
}

// Match PostgreSQL's calendar-month arithmetic, including the end of February.
function addMonths(day: string, count: number) {
  const date = new Date(day + 'T12:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + count + 1, 0);
  date.setUTCDate(Math.min(date.getUTCDate(), originalDay));
  return date.toISOString().slice(0, 10);
}

// Only the server has definitive stage identities. Derive a suggested date from
// recorded evidence, never an assertion that a stage is missing or was missed.
export function nextTopicReview(first: string, reviewDays: readonly string[]) {
  let due = addCalendarDays(first, (7 - new Date(first + 'T12:00:00Z').getUTCDay()) % 7)!;
  let stage = 0;
  for (const date of [...new Set(reviewDays)].sort()) {
    if (date < due) continue;
    if (++stage === 5) return null;
    due = stage === 1 ? addCalendarDays(date, 14)! : addMonths(date, stage - 1);
  }
  return {earliest: due, reason: stage ? 'repeat' as const : 'first' as const};
}

function reviewSlots(state: AppState, today: string, end: string, limits?:ReadonlyMap<string,number>) {
  const first = weekOf(today, today, state);
  if (!first) return [];
  const second = first.days[6].date < end ? weekOf(end, today, state) : null;
  const rest = new Set(state.day_marks.filter(m => m.kind === 'rest').map(m => m.mark_date));
  const days = [...first.days, ...(second?.days ?? [])].filter(d => d.date >= today && d.date <= end);
  return days.flatMap(day => {
    if (day.target === null || rest.has(day.date)) return [];
    const reviews = state.tasks.filter(t => t.plan_date === day.date && isReview(t));
    const minutes = reviews.reduce((sum, t) => sum + t.planned_minutes, 0);
    // Mirror the 20-minute scheduler slots, counting manual reviews too.
    const limit = day.minutes - minutes >= 360 ? 1 : 2;
    const free = Math.min(limit - reviews.length, Math.floor((limit * reviewMinutes - minutes) / reviewMinutes),
      Math.floor((day.target - day.minutes) / reviewMinutes),
      limits ? Math.floor((limits.get(day.date) ?? 0) / reviewMinutes) : Infinity);
    return free > 0 ? [{date: day.date, target: day.target, minutes: day.minutes, free}] : [];
  });
}

export function topicReviewPlan(state: AppState, today: string, topics: readonly Topic[], limits?:ReadonlyMap<string,number>) {
  const end = addCalendarDays(today, 6)!;
  const planned = new Map<string, PlannedReview>();
  const openTasks = new Map<string, Task>();
  const suggestions: ReviewSuggestion[] = [];
  if (!topics.length) return {planned, openTasks, suggestions};

  const byId = new Map(topics.map(t => [t.id, t]));
  const firstCrossing = new Map<string, string>();
  // The existing server series uses Istanbul calendar dates for this crossing.
  const calendar = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Istanbul', year:'numeric', month:'2-digit', day:'2-digit'});
  for (const event of state.topic_history) {
    if (!byId.has(event.topic_id) || event.old_mastery >= 2 || event.new_mastery < 2) continue;
    const date = calendar.format(new Date(event.changed_at));
    if (date <= today && date < (firstCrossing.get(event.topic_id) ?? '9999-12-31')) firstCrossing.set(event.topic_id, date);
  }

  const completed = new Map<string, string[]>();
  const timedTasks = new Set<string>();
  const reviewing = new Set<string>();
  const addReview = (id: string, day: string) => {
    const dates = completed.get(id) ?? [];
    dates.push(day);
    completed.set(id, dates);
  };
  const local = new Intl.DateTimeFormat('en-CA', {timeZone: state.settings?.timezone ?? 'Europe/Istanbul', year:'numeric', month:'2-digit', day:'2-digit'});
  for (const session of state.sessions) {
    if (!session.topic_id || !byId.has(session.topic_id) || !isReview(session)) continue;
    if (session.status !== 'finished') reviewing.add(session.topic_id);
    else if (session.finished_at && session.accumulated_seconds > 0) {
      addReview(session.topic_id, local.format(new Date(session.finished_at)));
      if (session.task_id) timedTasks.add(session.task_id);
    }
  }
  const otherDates = new Set<string>();
  for (const task of state.tasks) {
    if (!task.topic_id || !isRetainedTask(task, today)) continue;
    const topic = byId.get(task.topic_id);
    if (!topic) continue;
    if (task.progress === 1) {
      if (isReview(task) && !timedTasks.has(task.id)) addReview(topic.id, task.plan_date);
      continue;
    }
    if (!isReview(task)) {
      otherDates.add(topic.id + '|' + task.plan_date);
      const current = openTasks.get(topic.id);
      if (!current || task.plan_date < current.plan_date) openTasks.set(topic.id, task);
      continue;
    }
    const current = planned.get(topic.id);
    planned.set(topic.id, {
      topic, task: current && current.task.plan_date <= task.plan_date ? current.task : task,
      count: (current?.count ?? 0) + 1,
    });
  }

  for (const topic of topics) {
    if (planned.has(topic.id) || reviewing.has(topic.id)) continue;
    const first = topic.mastery >= 2 && firstCrossing.get(topic.id);
    const reviews = completed.get(topic.id) ?? [];
    const next = first ? nextTopicReview(first, reviews) : null;
    if (!next && !topic.review_requested) continue;
    const last = reviews.sort().at(-1);
    const earliest = next?.earliest ?? (last ? addCalendarDays(last, 14)! : today);
    if (earliest > end || last && last >= today) continue;
    suggestions.push({topic, earliest, reason: next?.reason ?? 'bookmark'});
  }
  suggestions.sort((a, b) => a.earliest.localeCompare(b.earliest)
    || Number(b.topic.review_requested) - Number(a.topic.review_requested)
    || a.topic.mastery - b.topic.mastery || a.topic.name.localeCompare(b.topic.name, 'tr'));
  const slots = reviewSlots(state, today, end, limits);
  for (const item of suggestions) {
    const day = slots.find(s => s.free > 0 && s.date >= item.earliest && !otherDates.has(item.topic.id + '|' + s.date));
    if (!day) continue;
    day.free--;
    day.minutes += reviewMinutes;
    item.slot = {date: day.date, target: day.target, minutes: day.minutes};
  }
  return {planned, openTasks, suggestions};
}
