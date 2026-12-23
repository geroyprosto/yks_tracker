import assert from 'node:assert/strict';
import test from 'node:test';
import {coachWeek} from '../src/lib/coach-week';
import {createChartPreviewState} from '../src/lib/chart-preview';
import {emptyState, type AppState, type DayPlan, type StudySession, type Task} from '../src/lib/domain/types';
import {defaultModules, emptyEducation} from '../src/lib/education';

const today = '2027-01-03'; // Sunday
const stamp = today + 'T09:00:00Z';
const now = Date.parse(stamp);
const factors = {easy:1,medium:1.25,hard:1.5};
function fixture():AppState {
  return {...emptyState(true),authenticated:true,server_now:stamp,settings:{
    display_name:'',timezone:'Europe/Istanbul',daily_target_minutes:60,weekday_targets:[30,40,50,60,70,80,90],
    exam_year:2027,exam_date:null,target_rank:null,difficulty_factors:factors,task_share:0.7,theme:'ocean',
    appearance:'dark',simple_view:false,reduced_motion:false,revision:1,
  }};
}
function plan(plan_date:string,target_minutes:number,version=1):DayPlan {
  return {id:plan_date,plan_date,target_minutes,version,task_share:0.7,difficulty_factors:factors,snapshot:[],changed_at:stamp};
}
function manual(study_date:string,duration_seconds:number) {
  return {id:study_date,study_date,duration_seconds,subject:'Matematik',created_at:stamp};
}
function task(plan_date:string,planned_minutes:number,progress=0):Task {
  return {id:plan_date,title:'Görev',plan_date,planned_minutes,progress,priority:'normal',exam:null,topic_id:null,
    subject:null,difficulty:'medium',weight_override:null,steps:[],study_type:'Tekrar',notes:'private-task',
    resource:'',completion_criteria:'',position:0,revision:1,created_at:stamp,updated_at:stamp};
}
function mark(mark_date:string,kind:'zero'|'rest') {
  return {id:mark_date,mark_date,kind,revision:1,created_at:stamp,updated_at:stamp};
}

test('two adjoining rolling windows include local midnight splits, manual dates and capped timers',()=>{
  const state=fixture();
  state.settings!.timezone='America/New_York';
  const overnight:StudySession={id:'overnight',title:'A',subject:null,task_id:null,topic_id:null,study_type:'Tekrar',
    mode:'stopwatch',status:'finished',target_seconds:null,started_at:'2026-12-28T04:30:00Z',
    active_since:null,finished_at:'2026-12-28T05:15:00Z',accumulated_seconds:2700,revision:1};
  const running={...overnight,id:'live',started_at:today+'T08:00:00Z',status:'running' as const,
    active_since:today+'T08:00:00Z',mode:'countdown' as const,target_seconds:900,accumulated_seconds:0,finished_at:null};
  state.sessions=[overnight,running];
  state.intervals=state.sessions.map(s=>({id:s.id,session_id:s.id,started_at:s.started_at,ended_at:s.finished_at}));
  state.manual_study_entries=[manual('2026-12-20',3600),manual('2026-12-21',600),
    manual('2026-12-28',600),manual('2027-01-04',9999)];
  const report=coachWeek(state,today,now);
  assert.deepEqual([report.previous.start,report.previous.end,report.start,report.end],
    ['2026-12-21','2026-12-27','2026-12-28',today]);
  assert.equal(report.previousSeconds,2400);
  assert.equal(report.seconds,2400);
  assert.equal(report.days[0].seconds,1500);
  assert.equal(report.manualSeconds,600);
  assert.equal(report.activeDays,2);
  assert.equal(report.days[6].partial,true);
  assert.equal(report.days[6].seconds,900);
  assert.equal(report.timezone,'America/New_York');
});

test('latest daily revision overrides weekday targets including explicit zero, rest and partial days are not scored',()=>{
  const state=fixture();
  state.day_plans=[plan('2026-12-28',0,2),plan('2026-12-28',60),plan('2026-12-29',20)];
  state.day_marks=[mark('2026-12-30','rest'),mark('2026-12-31','zero')];
  state.manual_study_entries=[manual('2026-12-28',60),manual('2026-12-29',1200),manual(today,7200)];
  const report=coachWeek(state,today,now);
  assert.deepEqual(report.days.map(d=>d.targetMinutes),[0,20,50,60,70,80,90]);
  assert.deepEqual([report.targetDays,report.metDays,report.missingDays,report.restDays,report.zeroDays],[2,1,2,1,1]);
  assert.equal(report.matchedDelta,null);
  assert.equal(report.previous.missingDays,7);
});

test('like-for-like change only includes matched recorded weekdays and excludes today',()=>{
  const state=fixture();
  state.manual_study_entries=[manual('2026-12-21',600),manual('2026-12-22',600),manual('2026-12-23',1200),
    manual('2026-12-27',3600),manual('2026-12-28',900),manual('2026-12-29',1200),
    manual('2026-12-31',2400),manual(today,60)];
  state.day_marks=[mark('2026-12-23','rest')];
  const report=coachWeek(state,today,now);
  assert.equal(report.matchedDays,2);
  assert.equal(report.matchedDelta,900);
  assert.equal(report.activeDays,4);
  assert.equal(report.previous.activeDays,4);
});

test('no history remains unknown, explicit zero is observed and question-only records never create time',()=>{
  const state=emptyState(true);
  const empty=coachWeek(state,today,now);
  assert.equal(empty.missingDays,6);
  assert.equal(empty.days[0].targetMinutes,null);
  assert.equal(empty.activeDays,0);
  assert.equal(empty.matchedDelta,null);
  state.practice_entries=[{id:'p',practice_date:today,subject:null,exam:null,question_count:0,test_count:3,
    revision:1,created_at:stamp,updated_at:stamp}];
  state.day_marks=[mark('2026-12-28','zero')];
  const report=coachWeek(state,today,now);
  assert.equal(report.missingDays,5);
  assert.equal(report.zeroDays,1);
  assert.equal(report.practiceEntries,1);
  assert.equal(report.questions,0);
  assert.equal(report.tests,3);
  assert.equal(report.seconds,0);
  assert.match(report.feedback,/Soru ve test/);
  assert.match(report.nextStep,/4 Ocak.*süre tut/);
  assert.doesNotMatch(report.nextStep,/Soru ve test|kaydın var/);
});

test('short advice keeps the suggested dates or duration without repeating the weekly evidence',()=>{
  const state=fixture();
  state.manual_study_entries=[manual('2026-12-28',1800),manual('2026-12-29',600)];
  const peak=coachWeek(state,today,now);
  assert.match(peak.feedback,/yarısından fazlası/);
  assert.match(peak.nextStep,/4 Ocak.*6 Ocak/);
  assert.doesNotMatch(peak.nextStep,/yarısından fazlası/);

  state.manual_study_entries=[manual('2026-12-28',900),manual('2026-12-29',900),manual('2026-12-30',600)];
  const reduced=coachWeek(state,today,now);
  assert.match(reduced.feedback,/kalan işi/);
  assert.match(reduced.nextStep,/4 Ocak.*15 dakikalık/);
  assert.doesNotMatch(reduced.nextStep,/hedefine ulaştın|kalan işi/);
});

test('feedback uses next week workload, avoids rest and zero-target days and preserves private content',()=>{
  const state=fixture();
  state.tasks=[task('2026-12-30',40,1),task('2026-12-30',20),task('2027-01-04',90)];
  state.day_marks=[mark('2027-01-05','rest')];
  state.day_plans=[plan('2027-01-06',0)];
  Object.assign(state,{journal_entries:[{id:'j',journal_date:today,original_text:'private-journal',structured_fields:{thoughts:'private-thoughts'},
    exclude_from_analysis:false,ai_shared_fields:[],created_at:stamp,updated_at:stamp,revision:1}]});
  const before=structuredClone(state);
  const report=coachWeek(state,today,now);
  assert.equal(report.completedTasks,1);
  assert.match(report.feedback,/4 Ocak/);
  assert.match(report.feedback,/7 Ocak/);
  assert.doesNotMatch(report.feedback,/5 Ocak|6 Ocak/);
  assert.match(report.nextStep,/4 Ocak.*(?:60 dk|1 sa).*7 Ocak/);
  assert.doesNotMatch(report.nextStep,/5 Ocak|6 Ocak/);
  assert.doesNotMatch(JSON.stringify(report),/private-/);
  assert.deepEqual(state,before);
});

test('hidden modules and non-YKS profiles produce no YKS prompts, timer instruction or disabled metrics',()=>{
  const state=fixture();
  state.education={...emptyEducation(),profile:{education_level:'university',yks_goal:false,grade:null,
    department:'',university_year:'',yks_track:'undecided',active_term_id:'current',revision:1,
    onboarding_completed_at:stamp,modules:{...defaultModules,tasks:false,results:false,statistics:false,timer:false}}};
  state.tasks=[task(today,60,1),task('2027-01-04',120)];
  state.practice_entries=[{id:'p',practice_date:today,subject:null,exam:null,question_count:100,test_count:1,
    revision:1,created_at:stamp,updated_at:stamp}];
  const report=coachWeek(state,today,now);
  assert.deepEqual(report.enabled,{statistics:false,tasks:false,results:false,practice:false,yks:false});
  assert.equal(report.questions,0);
  assert.equal(report.completedTasks,0);
  assert.doesNotMatch(report.feedback,/süreyi kaydet|soru|aşıyor/i);
  assert.doesNotMatch(report.nextStep,/süre|soru|aşıyor/i);
});

test('sample charts do not become coaching evidence, and disabled study days remain free',()=>{
  const state=fixture();
  state.settings!.weekday_targets.fill(0);
  const report=coachWeek(createChartPreviewState(state),today,now);
  assert.equal(report.seconds,0);
  assert.equal(report.questions,0);
  assert.equal(report.completedTasks,0);
  assert.equal(report.exams,0);
  assert.match(report.feedback,/dinlenme günü/);
  assert.match(report.nextStep,/döndüğünde/);
  assert.doesNotMatch(report.nextStep,/Ocak/);
});

test('school results remain in their own term and completed future tasks do not trigger overload advice',()=>{
  const state=fixture();
  const exam={id:'x',course_id:'c',term_id:'current',exam_date:today,assessment_type:'Sınav',assessment_name:'',
    course_name:'Ders',score:0,scale:100,created_at:stamp,updated_at:stamp,revision:1};
  state.education={...emptyEducation(),profile:{education_level:'university',yks_goal:false,grade:null,
    department:'',university_year:'',yks_track:'undecided',active_term_id:'current',revision:1,
    onboarding_completed_at:stamp,modules:defaultModules},results:[exam,{...exam,id:'y',term_id:'archived'}]};
  state.tasks=[task('2027-01-04',90,1)];
  const report=coachWeek(state,today,now);
  assert.equal(report.enabled.practice,false);
  assert.equal(report.exams,1);
  assert.equal(report.completedTasks,0);
  assert.doesNotMatch(report.feedback,/aşıyor/);
});
