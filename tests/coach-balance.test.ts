import assert from 'node:assert/strict';
import {test} from 'node:test';
import {balanceMovePayload, coachBalance} from '../src/lib/coach-balance';
import {emptyState, type AppState, type Task} from '../src/lib/domain/types';
import {defaultSetup, emptyEducation} from '../src/lib/education';

const today = '2026-12-31';
const tomorrow = '2027-01-01';
const stamp = today + 'T12:00:00.000Z';

function task(id:string, changes:Partial<Task> = {}):Task {
  return {id, title:id, plan_date:today, exam:null, subject:null, topic_id:null, resource:'', completion_criteria:'',
    planned_minutes:30, difficulty:'medium', progress:0, weight_override:null, priority:'normal', position:1, notes:'Özel',
    study_type:'Soru çözümü', steps:[], revision:3, created_at:stamp, updated_at:stamp, ...changes};
}
function state(...tasks:Task[]):AppState {
  const factors = {easy:1,medium:1.25,hard:1.5};
  return {...emptyState(true),authenticated:true,server_now:stamp,tasks,
    settings:{display_name:'Deneme',exam_year:2027,exam_date:null,target_rank:null,timezone:'Europe/Istanbul',
      weekday_targets:[0,0,0,60,50,40,0],daily_target_minutes:60,task_share:0.7,difficulty_factors:factors,
      theme:'ocean',appearance:'dark',reduced_motion:true,simple_view:false,revision:1}};
}

test('a rolling week crosses year boundaries, uses latest plans and only the unspent daily target', () => {
  const s = state(task('a'));
  s.manual_study_entries = [{id:'manual',study_date:today,subject:'Türkçe',duration_seconds:40*60,created_at:stamp}];
  s.day_plans = [2,1].map(version => ({id:String(version),version,plan_date:tomorrow,target_minutes:45*version,
    snapshot:[],task_share:0.7,difficulty_factors:s.settings!.difficulty_factors,changed_at:stamp}));
  const {days,suggestions} = coachBalance(s,today,null);
  assert.equal(days.length,7);
  assert.equal(days[6].date,'2027-01-06');
  assert.deepEqual(days.slice(0,3).map(day => day.capacity),[20,90,40]);
  assert.equal(days[3].capacity,0);
  assert.equal(suggestions[0].date,tomorrow);
  assert.equal(coachBalance(s,today,0).days[0].capacity,0);
  s.settings = null;
  assert.equal(coachBalance(s,today,null).days[0].capacity,null);
  assert.equal(coachBalance(s,today,null).suggestions.length,0);
});

test('lower priority tasks move first and suggestions never promise the same spare time twice', () => {
  const s = state(task('important',{priority:'high',planned_minutes:60}),
    task('a',{priority:'low'}),task('b',{priority:'low'}),task('done',{progress:1,plan_date:tomorrow,position:7}));
  const before = structuredClone(s);
  const {suggestions} = coachBalance(s,today,60);
  assert.deepEqual(suggestions.map(item=>item.task.priority),['low','low']);
  assert.deepEqual(suggestions.map(item=>item.date),[tomorrow,'2027-01-02']);
  assert.deepEqual(balanceMovePayload(s,today,60,suggestions[0].reviewKey),
    {id:'a',expected_revision:3,plan_date:tomorrow,position:8});
  assert.deepEqual(s,before);
});

test('an approval is invalid after a task revision, a target change, a new booking or a rest day', () => {
  const s = state(task('move'));
  const [{reviewKey}] = coachBalance(s,today,10).suggestions;
  assert.equal(balanceMovePayload(s,today,11,reviewKey),null);
  for (const mutate of [
    (v:AppState) => {v.tasks[0].revision++;},
    (v:AppState) => {v.tasks[0].progress = 1;},
    (v:AppState) => {v.tasks.push(task('new',{plan_date:tomorrow,planned_minutes:5}));},
    (v:AppState) => {v.day_marks.push({id:'r',mark_date:tomorrow,kind:'rest',revision:1,created_at:stamp,updated_at:stamp});},
  ]) {
    const changed = structuredClone(s);
    mutate(changed);
    assert.equal(balanceMovePayload(changed,today,10,reviewKey),null);
  }
});

test('retained tasks count once today, expiry is respected, and no move lands on a rest day', () => {
  const s = state(task('carried',{priority:'high',plan_date:'2026-12-29'}),
    task('expired',{priority:'high',plan_date:'2026-12-28'}),task('gone',{plan_date:'2026-12-30'}));
  const result = coachBalance(s,today,60);
  assert.equal(result.days[0].count,1);
  assert.equal(result.suggestions[0].date,today);
  assert.equal(result.suggestions[0].task.id,'carried');
  s.day_marks = [today,tomorrow].map(mark_date => ({id:mark_date,mark_date,kind:'rest',revision:1,created_at:stamp,updated_at:stamp}));
  assert.equal(coachBalance(s,today,60).suggestions[0].date,'2027-01-02');
});

test('completed steps and linked minutes overlap, while active and review tasks reserve time without being moved', () => {
  const s = state(task('partial',{planned_minutes:80,steps:[{id:'a',title:'a',completed:true},{id:'b',title:'b',completed:false}]}),
    task('active'),task('review',{study_type:'Tekrar',topic_id:'topic'}),task('automatic',{study_type:'Aralıklı tekrar'}),
    task('all done',{steps:[{id:'a',title:'a',completed:true}]}));
  s.sessions = ['partial','active'].map((task_id,i) => ({id:task_id,task_id,title:'a',topic_id:null,subject:null,
    study_type:'Soru çözümü',mode:'stopwatch',target_seconds:null,status:i?'paused':'finished',started_at:stamp,
    active_since:null,accumulated_seconds:600,finished_at:i?null:stamp,revision:1}));
  const result = coachBalance(s,today,10);
  assert.equal(result.days[0].minutes,120);
  assert.deepEqual(result.suggestions.map(item=>item.task.id),['partial']);
  assert.equal(result.suggestions[0].minutes,40);
  s.tasks[0].topic_id = 'topic';
  s.tasks[2].plan_date = tomorrow;
  assert.equal(coachBalance(s,today,10).suggestions.length,0);
});

test('no recommendations for archived courses, inactive modules or an unauthenticated preview', () => {
  const s = state(task('archived',{course_id:'old'}),task('hidden',{exam:'TYT'}));
  const profile = {...defaultSetup().profile,yks_goal:false,active_term_id:'term',onboarding_completed_at:stamp,revision:1};
  s.education = {...emptyEducation(),profile,courses:[{id:'old',term_id:'term',name:'Ders',normalized_name:'ders',
    context:'school',exam:null,archived:true,revision:1,created_at:stamp,updated_at:stamp}]};
  assert.equal(coachBalance(s,today,0).days[0].count,0);
  s.tasks.push(task('new'));
  profile.modules.tasks = false;
  assert.deepEqual(coachBalance(s,today,0),{days:[],suggestions:[]});
  assert.deepEqual(coachBalance({...state(task('a')),authenticated:false},today,0),{days:[],suggestions:[]});
});
