import assert from 'node:assert/strict';
import {test} from 'node:test';
import {commandSchema} from '../src/lib/domain/commands';
import {emptyState, type AppState, type Task, type StudySession} from '../src/lib/domain/types';
import {defaultSetup, emptyEducation} from '../src/lib/education';
import {nextStudyOptions, studyTimeChoices, studyTimerPayload} from '../src/lib/next-study';

const today = '2026-12-12';
const stamp = today + 'T09:00:00Z';
const taskId = '11111111-1111-4111-8111-111111111111';
const topicId = '22222222-2222-4222-8222-222222222222';
const courseId = '33333333-3333-4333-8333-333333333333';

function task(changes: Partial<Task> = {}): Task {
  return {
    id:taskId, title:'Fonksiyon tekrarı', plan_date:today, exam:'TYT', subject:'Matematik', topic_id:topicId,
    resource:'', completion_criteria:'', planned_minutes:40, difficulty:'medium', progress:0, weight_override:null,
    priority:'normal', position:0, notes:'Göreve ait özel not', study_type:'Tekrar', steps:[], revision:1,
    created_at:stamp, updated_at:stamp, ...changes,
  };
}
function state(...tasks: Task[]): AppState {
  return {...emptyState(true), authenticated:true, tasks, server_now:stamp};
}
function session(status: StudySession['status'], minutes = 10): StudySession {
  return {id:'session', title:'Tekrar', task_id:taskId, topic_id:topicId, subject:'Matematik', study_type:'Tekrar',
    mode:'stopwatch', target_seconds:null, status, started_at:stamp, active_since:status === 'running' ? stamp : null,
    accumulated_seconds:minutes * 60, finished_at:status === 'finished' ? stamp : null, revision:1};
}

test('study suggestions respect the daily window, carry expiry and priority without reordering the plan', () => {
  const data = state(
    task({id:'normal', planned_minutes:15}), task({id:'high', priority:'high'}),
    task({id:'old', priority:'high', plan_date:'2026-12-09'}),
    task({id:'carry', priority:'high', plan_date:'2026-12-10'}),
    task({id:'yesterday', priority:'high', plan_date:'2026-12-11'}),
    task({id:'old-normal', plan_date:'2026-12-11'}), task({id:'tomorrow', plan_date:'2026-12-13'}),
    task({id:'done', progress:1}), task({id:'done-by-steps', steps:[{id:'x',title:'Tekrar',completed:true}]}),
  );
  const before = structuredClone(data);
  const options = nextStudyOptions(data,today,15);
  // Four scheduled tasks (including completed ones) leave one carry slot.
  assert.deepEqual(options.map(option => option.task.id), ['yesterday','high','normal']);
  assert.equal(options[0].expires, '2026-12-14');
  const room = nextStudyOptions({...data, tasks:data.tasks.filter(t => t.id!=='done')},today,15);
  assert.deepEqual(room.map(option => option.task.id), ['carry','yesterday','high','normal']);
  assert.equal(room[0].expires, '2026-12-13');
  assert.equal(options[0].minutes,15);
  assert.deepEqual(data,before);
});

test('available time changes the recommendation and uses a short remaining goal without making up a target', () => {
  assert.deepEqual(studyTimeChoices(12 * 60 + 1), {choices:[13,15,30,45,60], preferred:13});
  assert.equal(studyTimeChoices(1).preferred,1);
  for (const target of [null,0,30 * 60]) assert.deepEqual(studyTimeChoices(target), {choices:[15,30,45,60], preferred:30});
  const data = state(task({id:'long', planned_minutes:50}), task({id:'short', planned_minutes:12}),
    task({id:'middle', planned_minutes:25}));
  assert.equal(nextStudyOptions(data,today,15)[0].task.id,'short');
  assert.equal(nextStudyOptions(data,today,30)[0].task.id,'middle');
  assert.equal(nextStudyOptions(data,today,60)[0].task.id,'long');
  assert.equal(nextStudyOptions(data,today,60)[0].minutes,50);
});

test('time and steps are not deducted twice, and spending the planned minutes never completes a task', () => {
  const data = state(task({steps:[{id:'a', title:'Anlatım', completed:true}, {id:'b', title:'Sorular', completed:false}]}));
  data.sessions = [session('finished',10), {...session('finished',40),task_id:null}];
  const first = nextStudyOptions(data,today,30)[0];
  assert.equal(first.estimate,20);
  assert.equal(first.nextStep,'Sorular');
  data.sessions = [session('finished',35)];
  assert.equal(nextStudyOptions(data,today,30)[0].minutes,5);
  data.sessions = [session('finished',40)];
  const overtime = nextStudyOptions(data,today,15)[0];
  assert.equal(overtime.estimate,null);
  assert.equal(overtime.minutes,15);
  assert.equal(overtime.task.progress,0);
  assert.equal(nextStudyOptions(state(task({planned_minutes:0})),today,30)[0].estimate,null);
});

test('an active timer, rest day, preview, unavailable module or archived course cannot trigger another session', () => {
  const data = state(task());
  for (const status of ['running','paused'] as const) {
    assert.deepEqual(nextStudyOptions({...data,sessions:[session(status)]},today,30),[]);
  }
  assert.deepEqual(nextStudyOptions({...data,authenticated:false},today,30),[]);
  assert.deepEqual(nextStudyOptions({...data,configured:false},today,30),[]);
  data.day_marks = [{id:'rest',mark_date:today,kind:'rest',revision:1,created_at:stamp,updated_at:stamp}];
  assert.deepEqual(nextStudyOptions(data,today,30),[]);
  data.day_marks = [];
  const profile = {...defaultSetup().profile, active_term_id:null, onboarding_completed_at:stamp, revision:1};
  for (const moduleName of ['tasks','timer']) {
    data.education = {...emptyEducation(), profile:{...profile,modules:{...profile.modules,[moduleName]:false}}};
    assert.deepEqual(nextStudyOptions(data,today,30),[]);
  }
  data.education = {...emptyEducation(),profile};
  data.tasks = [task({course_id:courseId})];
  assert.deepEqual(nextStudyOptions(data,today,30),[]);
  data.education.courses = [{id:courseId, context:'yks', exam:'TYT', name:'Matematik', normalized_name:'matematik',
    term_id:null, archived:true, revision:1, created_at:stamp, updated_at:stamp}];
  assert.deepEqual(nextStudyOptions(data,today,30),[]);
  data.education.courses[0].archived = false;
  const payload = studyTimerPayload(nextStudyOptions(data,today,15)[0]);
  assert.deepEqual(payload, {task_id:taskId, topic_id:topicId, course_id:courseId, title:'Fonksiyon tekrarı',
    subject:'Matematik', study_type:'Tekrar', mode:'countdown', target_seconds:900});
  assert.ok(commandSchema.safeParse({type:'timer.start',request_id:crypto.randomUUID(),payload}).success);
});
