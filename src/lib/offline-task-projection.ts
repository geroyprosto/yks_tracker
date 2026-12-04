import type {Task} from './domain/types';
import type {EducationState} from './education';
import {educationCourseLabel} from './study-course-filter';

export type OfflineTaskSummary = Pick<Task, 'id' | 'revision' | 'title' | 'progress'> & {date: string; subject: string};

export function offlineTaskProjection(education?: EducationState) {
  const courses = new Map(education?.courses.map(course => [course.id, educationCourseLabel(course, education)]));
  return (task: Task): OfflineTaskSummary => ({
    id: task.id, revision: task.revision, title: task.title, date: task.plan_date, progress: task.progress,
    subject: (task.course_id && courses.get(task.course_id)) || [task.exam, task.subject].filter(Boolean).join(' · '),
  });
}
