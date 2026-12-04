import type {Task} from './domain/types';
import {addCalendarDays} from './yks-countdown';

/** The plan day is followed by two full extra days only for high priority. */
export function taskExpirationDay(task: Task): string {
  return addCalendarDays(task.plan_date, task.priority === 'high' ? 3 : 1)!;
}

/** Expiry follows calendar days in the student's configured timezone. */
export function isRetainedTask(task: Task, today: string): boolean {
  return task.progress === 1 || taskExpirationDay(task) > today;
}

export function isCarriedTask(task: Task, today: string): boolean {
  return task.plan_date < today && task.progress < 1 && isRetainedTask(task, today);
}
