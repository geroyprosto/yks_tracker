import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyState, type DayPlan, type StudySession, type Task, type Topic} from '../src/lib/domain/types';
import {nextTopicReview, topicReviewPlan} from '../src/lib/topic-reviews';

const today = '2026-12-12'; // Saturday, so the seven-day window spans two planning weeks.
const stamp = today + 'T09:00:00Z';
function topic(id: string, patch: Partial<Topic> = {}): Topic {
  return {id, name:id, exam:'TYT', subject:'Matematik', parent_id:null, mastery:3,
    review_requested:false, notes:'', source:'', next_step:'', revision:1, updated_at:stamp, ...patch};
}
function task(id: string, topic_id: string | null, patch: Partial<Task> = {}): Task {
  return {id, topic_id, title:id, plan_date:today, exam:null, subject:null, resource:'', completion_criteria:'',
    planned_minutes:20, difficulty:'medium', progress:0, weight_override:null, priority:'normal', position:0,
    notes:'', study_type:'Tekrar', steps:[], revision:1, created_at:stamp, updated_at:stamp, ...patch};
}
function plan(plan_date: string, target_minutes: number, version = 1): DayPlan {
  return {id:plan_date, plan_date, version, target_minutes, task_share:0.7,
    difficulty_factors:{easy:1,medium:1.25,hard:1.5}, snapshot:[], changed_at:stamp};
}
function crossing(topic_id: string, changed_at: string) {
  return {id:topic_id+changed_at, topic_id, old_mastery:1, new_mastery:2, changed_at};
}

test('the first Sunday includes completion Sunday, later intervals follow actual review days and clamp month ends', () => {
  assert.equal(nextTopicReview('2026-01-05', [])?.earliest, '2026-01-11');
  assert.equal(nextTopicReview('2026-01-11', [])?.earliest, '2026-01-11');
  const reviews = ['2026-01-11', '2026-01-11', '2026-01-16'];
  assert.equal(nextTopicReview('2026-01-11', reviews)?.earliest, '2026-01-25');
  reviews.push('2026-01-31');
  assert.equal(nextTopicReview('2026-01-11', reviews)?.earliest, '2026-02-28');
  reviews.push('2026-02-28', '2026-04-28');
  assert.equal(nextTopicReview('2026-01-11', reviews)?.earliest, '2026-07-28');
  assert.equal(nextTopicReview('2026-01-11', [...reviews, '2026-07-28']), null);
});

test('only recorded first crossings or bookmarks start suggestions; local Sunday boundaries and current level matter', () => {
  const state = emptyState(true);
  state.topics = [topic('no-history'),topic('old'),topic('recent'),topic('relearning',{mastery:1}),
    topic('marked',{mastery:1,review_requested:true})];
  state.topic_history = [crossing('old','2026-12-10T08:00:00Z'), crossing('old','2026-12-02T08:00:00Z'),
    crossing('relearning','2026-12-01T12:00:00Z'), crossing('recent','2026-12-06T21:00:00Z')];
  const before = structuredClone(state);
  const {suggestions} = topicReviewPlan(state,today,state.topics);
  assert.deepEqual(suggestions.map(s=>[s.topic.id,s.earliest,s.reason,s.slot]),[
    ['old','2026-12-06','first',undefined], ['marked',today,'bookmark',undefined], ['recent','2026-12-13','first',undefined],
  ]);
  assert.deepEqual(state, before);
});

test('the rolling plan respects rest days, latest zero overrides, heavy days, existing reviews and daily targets', () => {
  const state = emptyState(true);
  state.topics = ['A','B','C','D','E'].map(id=>topic(id,{review_requested:true}));
  state.day_plans = [plan(today,90),plan('2026-12-13',0,2),plan('2026-12-13',90),plan('2026-12-14',600),
    plan('2026-12-15',60),plan('2026-12-16',19),plan('2026-12-17',40),plan('2026-12-19',60)];
  state.day_marks = [{id:'rest',mark_date:today,kind:'rest',revision:1,created_at:stamp,updated_at:stamp}];
  state.tasks = [task('heavy',null,{plan_date:'2026-12-14',study_type:'Soru çözümü',planned_minutes:360}),
    task('review',null,{plan_date:'2026-12-15',study_type:'Aralıklı tekrar'})];
  const {suggestions} = topicReviewPlan(state,today,state.topics);
  assert.deepEqual(suggestions.map(item=>item.slot),[
    {date:'2026-12-14',minutes:380,target:600}, {date:'2026-12-15',minutes:40,target:60},
    {date:'2026-12-17',minutes:20,target:40}, {date:'2026-12-17',minutes:40,target:40}, undefined,
  ]);
});

test('open linked reviews take precedence; carried ones survive, expired ones do not, ordinary tasks only block their day', () => {
  const state = emptyState(true);
  state.topics = ['active','old','other'].map(id=>topic(id,{review_requested:true}));
  state.day_plans = [plan(today,60),plan('2026-12-13',120)];
  state.tasks = [task('auto','active',{plan_date:'2026-12-13',study_type:'Aralıklı tekrar'}),
    task('carried','active',{plan_date:'2026-12-11',priority:'high'}),task('expired','old',{plan_date:'2026-12-11'}),
    task('practice','other',{study_type:'Soru çözümü'})];
  const result = topicReviewPlan(state,today,state.topics);
  assert.equal(result.planned.size,1);
  assert.equal(result.planned.get('active')?.task.id,'carried');
  assert.equal(result.planned.get('active')?.count,2);
  assert.equal(result.openTasks.get('other')?.id,'practice');
  assert.deepEqual(result.suggestions.map(s=>[s.topic.id,s.slot?.date]),[['old',today],['other','2026-12-13']]);
});

test('a completed review timer sets the next spacing date; a pending timer or review completed today prevents a repeat', () => {
  const state = emptyState(true);
  state.topics = ['A','B','C'].map(id=>topic(id,{review_requested:true}));
  state.topic_history = [crossing('A','2026-11-20T09:00:00Z')];
  const session:StudySession = {id:'s',task_id:'a',topic_id:'A',study_type:'Tekrar',title:'A',status:'finished',
    subject:null, mode:'stopwatch', target_seconds:null, accumulated_seconds:1200,active_since:null,
    started_at:'2026-11-30T20:50:00Z',finished_at:'2026-11-30T21:10:00Z',revision:2};
  state.sessions = [session,{...session,id:'s2',task_id:null,topic_id:'B',status:'running',active_since:stamp,finished_at:null}];
  state.tasks = [task('a','A',{progress:1,plan_date:'2026-11-22'}),task('c','C',{progress:1})];
  const {suggestions} = topicReviewPlan(state,today,state.topics);
  assert.deepEqual(suggestions.map(s=>[s.topic.id,s.earliest,s.reason]),[['A','2026-12-15','repeat']]);
});
