import type {AppState, Task} from './domain/types';
import {taskCompletion} from './progress';
import {isCarriedTask, taskExpirationDay} from './task-lifetime';
import {dailyTasks} from './daily-tasks';

const priorities = {high: 0, normal: 1, low: 2};

// Equal priorities keep the existing plan order when sorting the dashboard.
export function compareTaskPriority(a: Task, b: Task) {
  return priorities[a.priority] - priorities[b.priority];
}

export function studyTimeChoices(remainingSeconds: number | null) {
  const minutes = remainingSeconds && remainingSeconds > 0 ? Math.ceil(remainingSeconds / 60) : null;
  const choices = [15, 30, 45, 60];
  if (minutes && minutes < 60 && !choices.includes(minutes)) choices.push(minutes);
  return {choices: choices.sort((a,b) => a - b), preferred: Math.min(30, minutes ?? 30)};
}

export type StudySuggestion = {
  task: Task;
  expires: string | null;
  estimate: number | null;
  minutes: number;
  nextStep?: string;
};

/** Suggestions never change task progress or the order of the student's plan. */
export function nextStudyOptions(state: AppState, today: string, available: number): StudySuggestion[] {
  if (state.education?.profile?.modules.timer === false) return [];
  return studyTaskOptions(state, today, available);
}

// Planning is still useful for students who have disabled the timer.
export function studyTaskOptions(state: AppState, today: string, available: number): StudySuggestion[] {
  const profile = state.education?.profile;
  if (!state.configured || !state.authenticated || profile?.modules.tasks === false ||
      state.sessions.some(session => session.status !== 'finished') ||
      state.day_marks.some(mark => mark.mark_date === today && mark.kind === 'rest') ||
      !Number.isInteger(available) || available < 1 || available > 360) return [];

  const courses = new Set(state.education?.courses.filter(course => !course.archived &&
    (course.context === 'yks' ? profile?.yks_goal !== false : course.term_id === profile?.active_term_id &&
      !state.education?.terms.some(term => term.id === course.term_id && term.archived))).map(course => course.id));
  const recorded = new Map<string, number>();
  for (const session of state.sessions) {
    if (session.task_id) recorded.set(session.task_id, (recorded.get(session.task_id) ?? 0) + session.accumulated_seconds);
  }
  const options: StudySuggestion[] = [];
  const {main, reviews} = dailyTasks(state.tasks, today, today, state.settings?.timezone);
  for (const task of [...main, ...reviews]) {
    const carried = isCarriedTask(task, today);
    if ((!carried && task.plan_date !== today) || task.progress >= 1 || (task.course_id && !courses.has(task.course_id)) ||
        (profile?.yks_goal === false && (task.exam || task.topic_id))) continue;
    const progress = taskCompletion(task);
    if (progress >= 1) continue;
    // Steps and linked timers can describe the same work. Never subtract it twice.
    // An open task can outlast its plan. In that case offer a time box without
    // claiming any specific amount of work remains.
    const planned = task.planned_minutes * 60;
    const left = Math.min(Math.round(planned * (1 - progress)), planned - (recorded.get(task.id) ?? 0));
    const estimate = left > 0 ? Math.ceil(left / 60) : null;
    options.push({task, expires: carried ? taskExpirationDay(task) : null, estimate,
      minutes: Math.min(available, estimate ?? available), nextStep: task.steps.find(step => !step.completed)?.title});
  }
  const fits = (item: StudySuggestion) => item.estimate !== null && item.estimate <= available;
  const gap = (item: StudySuggestion) => item.estimate === null ? Number.MAX_SAFE_INTEGER : Math.abs(available - item.estimate);
  return options.sort((a, b) =>
    Number(!a.expires) - Number(!b.expires) ||
    (a.expires ?? '').localeCompare(b.expires ?? '') ||
    compareTaskPriority(a.task, b.task) ||
    Number(fits(b)) - Number(fits(a)) || gap(a) - gap(b) ||
    a.task.position - b.task.position || a.task.created_at.localeCompare(b.task.created_at) || a.task.id.localeCompare(b.task.id));
}

export function studyTimerPayload({task, minutes}: StudySuggestion) {
  return {
    title:task.title, task_id:task.id, topic_id:task.topic_id, course_id:task.course_id ?? null,
    subject:task.subject, study_type:task.study_type, mode:'countdown', target_seconds:minutes * 60,
  };
}
