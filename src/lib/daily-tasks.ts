import type {StudyType, Task} from './domain/types';
import {isCarriedTask, isRetainedTask, taskExpirationDay} from './task-lifetime';
import {localDate} from './ui';

// Older planner clients only supplied a title. Read the explicit type segment,
// never a keyword in a subject, source or instructions.
export function planTitleType(title: string): StudyType | undefined {
  const label = title.match(/^\d{1,2}[:.]\d{2}(?:\s*[-–—]\s*\d{1,2}[:.]\d{2})?\s*\|\s*([^|]+)\|/u)?.[1].trim().toLocaleLowerCase('tr');
  if (!label) return;
  if (/^konu anlatımı(?:$| \+)/.test(label)) return 'Konu anlatımı';
  if (/^(?:aynı gün )?yanlış analizi$/.test(label)) return 'Yanlış analizi';
  if (label === 'aralıklı tekrar') return 'Aralıklı tekrar';
  if (/^(?:(?:sınırlı )?anki tekrarı|tekrar)$/.test(label)) return 'Tekrar';
  if (/^(?:(?:bağımsız )?soru çözümü|süreli paragraf çözümü|temel alıştırma)(?:$| \+)/.test(label)) return 'Soru çözümü';
}

export function withPlanType(task: Task) {
  if (task.study_type !== 'Soru çözümü') return task;
  const type = planTitleType(task.title);
  return type && type !== task.study_type ? {...task, study_type: type} : task;
}

// The card already shows the study type above the title. Keep the original
// title for edits, sync, search and accessibility labels.
export function taskCardTitle(task: Task) {
  const [time, type, ...rest] = task.title.split('|').map(part => part.trim());
  if (type !== task.study_type || !rest[0] || !planTitleType(task.title)) return task.title;
  return time + ' · ' + rest.join(' | ');
}

// Scheduled reviews keep their own IDs, progress and links to the topic series.
export function isReviewStep(task: Task) {
  const type = withPlanType(task).study_type;
  return type === 'Aralıklı tekrar' ||
    (task.planned_minutes > 0 && task.planned_minutes <= 10 &&
      (type === 'Tekrar' || type === 'Hızlı gözden geçirme' || /\banki\b/i.test(task.title)));
}

export function taskOrder(a: Task, b: Task) {
  return a.position - b.position || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

export function taskCountLabel(tasks: Task[]) {
  const reviews = tasks.filter(isReviewStep).length;
  const main = tasks.length - reviews;
  if (!reviews) return main + ' görev';
  return (main ? main + ' görev · ' : '') + reviews + ' alt görev';
}

export function dailyTasks(all: Task[], date: string, today: string, timezone?: string) {
  const scheduled = all.filter(t => t.plan_date === date && isRetainedTask(t, today)).map(withPlanType).sort(taskOrder);
  const main = scheduled.filter(t => !isReviewStep(t));
  const reviews = scheduled.filter(isReviewStep);
  const earlier: Task[] = [];
  if (date === today) {
    // Finishing a carried lesson must not cause another to take its place.
    const recentlyFinished = (t: Task) => t.progress === 1 && t.priority === 'high' && t.plan_date < today &&
      taskExpirationDay(t) > today && localDate(new Date(t.updated_at), timezone) === today;
    const pending = all.filter(t => isCarriedTask(t, today) || recentlyFinished(t)).map(withPlanType).sort((a, b) =>
      Number(b.progress === 1) - Number(a.progress === 1) || Number(b.progress > 0) - Number(a.progress > 0) ||
      b.plan_date.localeCompare(a.plan_date) || taskOrder(a,b));
    // Never hide or delete a scheduled task. Overflow remains accessible in the
    // previous plans section, without becoming another obligation today.
    let slots = Math.min(2, 5 - main.length);
    const types = new Set(main.map(t => t.study_type));
    for (const task of pending) {
      const type = task.study_type;
      const critical = type === 'Konu anlatımı' || type === 'Yanlış analizi';
      const oldTemplate = /^\d{1,2}[:.]\d{2}(?:\s*[-–—]\s*\d{1,2}[:.]\d{2})?\s*(?:\||[AT]YT )/u.test(task.title);
      if (isReviewStep(task)) {
        if (task.progress < 1) reviews.push(task);
      } else if (slots <= 0 || (critical && types.has(type)) || (oldTemplate && !critical && task.progress === 0)) {
        if (task.progress < 1) earlier.push(task);
      } else {
        if (task.progress < 1) main.push(task);
        types.add(type);
        slots--;
      }
    }
  }
  return {scheduled, main, reviews, earlier};
}

// task.move is an adjacent swap in the complete stored order, which may also
// contain review rows between two main tasks.
export function moveCount(scheduled: Task[], visible: Task[], from: number, to: number) {
  const index = (i: number) => scheduled.findIndex(task => task.id === visible[i]?.id);
  const start = index(from), end = index(to);
  return start < 0 || end < 0 ? 0 : Math.abs(end - start);
}

export function durationOptions(...extra: number[]) {
  return [...new Set([15, 30, 40, 45, 50, 60, 75, 90, 105, 120, 135, 150, 165, 180, ...extra])].sort((a, b) => a - b);
}
