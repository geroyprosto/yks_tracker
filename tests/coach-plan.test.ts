import assert from 'node:assert/strict';
import {test} from 'node:test';
import {coachBalance} from '../src/lib/coach-balance';
import type {CoachSignal} from '../src/lib/coach-evidence';
import {
  blockCourse, blockFields, blockTask, coachPlan, defaults, parsePreferences,
  signalBlock, weeklyAdditions, type CheckIn,
} from '../src/lib/coach-plan';
import {emptyState, type AppState, type StudySession, type Task, type Topic} from '../src/lib/domain/types';
import {defaultModules, emptyEducation} from '../src/lib/education';

const today = '2026-12-12';
const stamp = today + 'T09:00:00.000Z';
const now = Date.parse(stamp);
const minute = 60000, day = 86400000;
const examSignal: CoachSignal = {
  key:'exam:deneme-3:matematik',kind:'exam',examId:'deneme-3',label:'TYT · Matematik',
  subject:'Matematik',exam:'TYT',courseId:'tyt-mat',evidence:'Son iki denemede de yanlışın var.',
  advice:'Yanlışlarını çözüme bakmadan yeniden çöz.',
};
const schoolSignal: CoachSignal = {
  key:'course:okul',kind:'course',label:'Fizik',subject:'Fizik',exam:null,courseId:'okul',
  evidence:'Güz döneminde 65 / 100',advice:'Puan kaybettiğin bölümü yeniden çöz.',
};
const topicSignal: CoachSignal = {
  key:'topic:fonksiyon',kind:'topic',label:'Fonksiyonlar',subject:'Matematik',exam:'TYT',
  topicId:'fonksiyon',evidence:'Konu anlatımı tamamlandı.',advice:'Örnekleri bağımsız çöz.',
};

function student(): AppState {
  return {...emptyState(true),authenticated:true,server_now:stamp,
    settings:{display_name:'Öğrenci',exam_year:2027,exam_date:null,target_rank:null,timezone:'Europe/Istanbul',
      daily_target_minutes:120,weekday_targets:Array(7).fill(60),task_share:0.7,difficulty_factors:{easy:1,medium:1.25,hard:1.5},
      theme:'ocean',appearance:'dark',reduced_motion:true,simple_view:false,revision:1},
    education:{...emptyEducation(),profile:{education_level:'high_school',grade:12,university_year:'',department:'',
      yks_goal:true,yks_track:'sayisal',active_term_id:'guz',onboarding_completed_at:stamp,revision:1,modules:{...defaultModules}},
      terms:[{id:'guz',academic_year:'2026-2027',name:'Güz',starts_on:null,ends_on:null,archived:false,revision:1,created_at:stamp}],
      courses:[
        {id:'tyt-mat',term_id:null,context:'yks',exam:'TYT',name:'Matematik',normalized_name:'matematik',
          catalog_subject:'Matematik',archived:false,revision:1,created_at:stamp,updated_at:stamp},
        {id:'okul',term_id:'guz',context:'school',exam:null,name:'Fizik',normalized_name:'fizik',
          archived:false,revision:1,created_at:stamp,updated_at:stamp},
      ]}};
}

function task(id:string, changes:Partial<Task> = {}):Task {
  return {id,title:id,plan_date:today,exam:'TYT',subject:'Matematik',topic_id:null,course_id:'tyt-mat',resource:'',
    completion_criteria:'',planned_minutes:20,difficulty:'medium',progress:0,weight_override:null,priority:'normal',
    position:0,notes:'Özel görev notu',study_type:'Soru çözümü',steps:[],revision:1,created_at:stamp,updated_at:stamp,...changes};
}

function topic():Topic {
  return {id:'fonksiyon',name:'Fonksiyonlar',subject:'Matematik',exam:'TYT',parent_id:null,mastery:2,
    notes:'',review_requested:false,source:'',next_step:'',revision:1,updated_at:stamp};
}

function session(minutes:number, end:number, changes:Partial<StudySession> = {}):StudySession {
  return {id:'session-'+end,title:'TYT Matematik',task_id:null,topic_id:null,course_id:'tyt-mat',subject:'TYT Matematik',
    study_type:'Soru çözümü',mode:'stopwatch',target_seconds:null,status:'finished',started_at:new Date(end-minutes*minute).toISOString(),
    active_since:null,accumulated_seconds:minutes*60,finished_at:new Date(end).toISOString(),revision:2,...changes};
}

test('saved coaching preferences accept only supported values and never restore unrelated fields',()=>{
  assert.deepEqual(parsePreferences('{"focus":"recall","rhythm":"light","minutes":99}'),{focus:'recall',rhythm:'light'});
  for (const raw of [null,'','{','null','{}','{"rhythm":"normal","focus":"constructor"}','{"rhythm":"__proto__","focus":"finish"}']) {
    assert.equal(parsePreferences(raw),null);
  }
});

test('review dates honor time already spent, short check-ins and open timers even if raw task load is zero',()=>{
  const s=student();
  s.topics=[{...topic(),review_requested:true}];
  s.manual_study_entries=[{id:'manual',study_date:today,duration_seconds:55*60,subject:'Biyoloji',created_at:stamp}];
  assert.equal(coachPlan(s,today,now,defaults,null,[]).reviews[0].slot?.date,'2026-12-13');
  s.manual_study_entries=[];
  const short:CheckIn={day:today,minutes:15,baseline:0,...defaults};
  assert.equal(coachPlan(s,today,now,defaults,short,[]).reviews[0].slot?.date,'2026-12-13');
  s.sessions=[session(5,now,{status:'paused',finished_at:null})];
  assert.equal(coachPlan(s,today,now,defaults,null,[]).reviews[0].slot?.date,'2026-12-13');
  s.sessions=[];
  assert.equal(coachPlan(s,today,now,defaults,null,[]).reviews[0].slot?.date,today);
});

test('latest daily plan, Istanbul midnight and check-in baseline limit the available minutes independently',()=>{
  const s = student();
  s.day_plans = [2,1].map(version=>({id:'plan-'+version,plan_date:today,version,target_minutes:version*25,
    task_share:0.7,difficulty_factors:s.settings!.difficulty_factors,snapshot:[],changed_at:stamp}));
  const split = session(25,Date.parse('2026-12-11T21:15:00Z'));
  s.sessions = [split];
  s.intervals = [{id:'split',session_id:split.id,started_at:split.started_at,ended_at:split.finished_at}];
  s.manual_study_entries = [{id:'manual',study_date:today,duration_seconds:12*60,subject:'Fizik',created_at:stamp}];
  s.tasks = [task('Temel kavramlar',{planned_minutes:45})];
  const before = structuredClone(s);
  const check:CheckIn = {day:today,baseline:20*60,minutes:10,rhythm:'light',focus:'finish'};
  const plan = coachPlan(s,today,now,defaults,check,[]);
  assert.deepEqual([plan.target,plan.done,plan.left,plan.available,plan.limit],[50,27*60,23,3,15]);
  assert.deepEqual(plan.blocks.map(block=>block.minutes),[3]);
  const stale = coachPlan(s,today,now,defaults,{...check,day:'2026-12-11'},[]);
  assert.equal(stale.checkIn,null);
  assert.equal(stale.available,23);
  assert.equal(stale.focus,defaults.focus);
  assert.deepEqual(s,before);
  s.manual_study_entries[0].duration_seconds += 3*60;
  assert.deepEqual(coachPlan(s,today,now,defaults,check,[]).blocks,[]);
});

test('a saved zero goal stops automatic blocks, while a missing goal stays unknown',()=>{
  const s = student();
  s.settings!.weekday_targets[5] = 0;
  const zero = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.equal(zero.left,0);
  assert.deepEqual(zero.blocks,[]);
  s.settings = null;
  const missing = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.equal(missing.target,null);
  assert.equal(missing.left,null);
  assert.equal(missing.available,30);
});

test('normal pace uses recent completed sessions only; forced pace and disabled timers override the median',()=>{
  const s = student();
  s.sessions = [15,25,45,55].map((minutes,i)=>session(minutes,now-(i+1)*day));
  s.sessions.push(session(4,now-5*day),session(181,now-6*day),session(60,now-28*day),session(80,now+day));
  const plan = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.deepEqual(plan.typical,{count:4,minutes:35});
  assert.equal(plan.blocks[0].minutes,35);
  assert.equal(coachPlan(s,today,now,{...defaults,rhythm:'light'},null,[examSignal]).blocks[0].minutes,15);
  assert.equal(coachPlan(s,today,now,{...defaults,rhythm:'deep'},null,[examSignal]).blocks[0].minutes,50);
  s.education!.profile!.modules.timer = false;
  assert.equal(coachPlan(s,today,now,defaults,null,[examSignal]).typical,null);
});

test('an explicit course takes precedence, expires at midnight and cannot reveal archived courses',()=>{
  const s=student();
  const check:CheckIn={...defaults,day:today,baseline:0,minutes:45,courseId:'okul'};
  s.tasks=[task('matematik',{priority:'high'})];
  assert.equal(coachPlan(s,today,now,defaults,check,[examSignal]).blocks[0].courseId,'okul');
  assert.equal(coachPlan(s,today,now,defaults,{...check,day:'2026-12-11'},[examSignal]).blocks[0].courseId,'tyt-mat');
  s.education!.courses[1].archived=true;
  assert.equal(coachPlan(s,today,now,defaults,check,[examSignal]).blocks[0].courseId,'tyt-mat');
});

test('even a starter respects a short learned pace, the active school course and a dismissal',()=>{
  const s = student();
  s.sessions = [6,8,10].map((minutes,i)=>session(minutes,now-(i+1)*day));
  const plan = coachPlan(s,today,now,defaults,null,[]);
  assert.equal(plan.limit,10);
  assert.equal(plan.blocks[0].key,'starter');
  assert.equal(plan.blocks[0].minutes,10);
  assert.equal(plan.blocks[0].courseId,'okul');
  assert.deepEqual(coachPlan(s,today,now,defaults,null,[],['starter']).blocks,[]);
});

test('a rest day, an active or paused timer and a preview never offer a second start',()=>{
  const s = student();
  const check:CheckIn = {...defaults,day:today,baseline:0,minutes:45};
  s.day_marks = [{id:'rest',mark_date:today,kind:'rest',revision:1,created_at:stamp,updated_at:stamp}];
  const rest = coachPlan(s,today,now,defaults,check,[examSignal]);
  assert.equal(rest.available,0);
  assert.deepEqual(rest.blocks,[]);
  s.day_marks = [];
  for (const status of ['running','paused'] as const) {
    s.sessions = [session(15,now,{status,finished_at:null,active_since:status==='running'?stamp:null})];
    assert.deepEqual(coachPlan(s,today,now,defaults,check,[examSignal]).blocks,[]);
  }
  s.sessions = [];
  assert.deepEqual(coachPlan({...s,authenticated:false},today,now,defaults,null,[examSignal]).blocks,[]);
  assert.deepEqual(coachPlan({...s,configured:false},today,now,defaults,null,[examSignal]).blocks,[]);
});

test('carried work stays first; focus, remaining steps, skips and the total budget determine the rest',()=>{
  const s = student();
  s.tasks = [task('Öncelikli',{priority:'high'}),task('Normal',{planned_minutes:10}),
    task('Devreden',{priority:'high',plan_date:'2026-12-10',planned_minutes:30,progress:0.5,
      steps:[{id:'a',title:'Örnekler',completed:true},{id:'b',title:'Kendi çözümün',completed:false}]}),
    task('Süresi doldu',{priority:'high',plan_date:'2026-12-09'})];
  const a = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.deepEqual(a.blocks.map(block=>block.minutes),[15,20,10,15]);
  assert.deepEqual(a.blocks[0].steps,['Kendi çözümün']);
  assert.equal(a.blocks[1].task?.id,'Öncelikli');
  const b = coachPlan(s,today,now,{...defaults,focus:'exam'},null,[examSignal]);
  assert.deepEqual(b.blocks.map(block=>block.key),['task:Devreden',examSignal.key,'task:Öncelikli']);
  assert.deepEqual(b.blocks.map(block=>block.minutes),[15,30,15]);
  const skip = ['task:Öncelikli','task:Devreden','task:Normal'];
  const c = coachPlan(s,today,now,defaults,null,[examSignal,examSignal],skip);
  assert.deepEqual(c.blocks.map(block=>block.key),[examSignal.key]);
  assert.deepEqual(coachPlan(s,today,now,defaults,null,[examSignal],[...skip,examSignal.key]).blocks,[]);
});

test('near-exam priorities reflect the saved date only in YKS mode',()=>{
  const s = student();
  s.tasks = [task('Rutin')];
  s.settings!.exam_date = '2026-12-26';
  const plan = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.equal(plan.daysLeft,14);
  assert.equal(plan.blocks[0].key,examSignal.key);
  s.settings!.exam_date = '2026-12-27';
  assert.equal(coachPlan(s,today,now,defaults,null,[examSignal]).blocks[0].task?.id,'Rutin');
  s.education!.profile!.yks_goal = false;
  assert.equal(coachPlan(s,today,now,defaults,null,[]).daysLeft,null);
});

test('topic and course links reuse retained work and keep valid task fields even at the title limit',()=>{
  const s = student();
  const review = signalBlock(topicSignal,20);
  assert.equal(blockCourse(s,review),'tyt-mat');
  const long = blockFields(s,{...review,title:'A'.repeat(239)+'🧮'});
  assert.deepEqual(long,{title:'A'.repeat(239),topic_id:'fonksiyon',course_id:'tyt-mat',subject:'Matematik',study_type:'Tekrar'});
  s.tasks = [task('expired',{topic_id:'fonksiyon',plan_date:'2026-12-10'}),
    task('planned',{topic_id:'fonksiyon',plan_date:'2026-12-14'}),
    task('okul çalışması',{course_id:'okul',exam:null,subject:'Fizik'})];
  assert.equal(blockTask(s,review,today)?.id,'planned');
  assert.equal(blockTask(s,signalBlock(schoolSignal,25),today)?.id,'okul çalışması');
  s.education!.profile!.modules.tasks = false;
  assert.equal(blockTask(s,review,today),undefined);
});

test('renamed YKS courses and prefixed session subjects cannot duplicate the same analysis',()=>{
  const s = student();
  const block = signalBlock(examSignal,25);
  s.education!.courses[0].name = 'Matematik grubu';
  s.tasks = [task('existing',{title:block.title,subject:'Matematik grubu'})];
  assert.equal(blockTask(s,block,today)?.id,'existing');
  s.tasks = [];
  s.sessions = [session(25,now-minute,{title:block.title,subject:'TYT Matematik grubu',study_type:'Yanlış analizi'})];
  s.intervals = s.sessions.map(item=>({id:'i',session_id:item.id,started_at:item.started_at,ended_at:item.finished_at}));
  const plan = coachPlan(s,today,now,defaults,null,[examSignal]);
  assert.equal(plan.left,35);
  assert.deepEqual(plan.blocks,[]);
  const additions = weeklyAdditions(s,today,plan,coachBalance(s,today,plan.left).days,[examSignal]);
  assert.deepEqual(additions,[]);
  s.sessions[0].course_id = null;
  s.sessions[0].subject = 'TYT Matematik';
  assert.deepEqual(coachPlan(s,today,now,defaults,null,[examSignal]).blocks,[]);
  s.sessions[0].subject = 'AYT Matematik';
  assert.equal(coachPlan(s,today,now,defaults,null,[examSignal]).blocks[0].key,examSignal.key);
});

test('an active timer reserves today and weekly suggestions stay inside the five-day preview limit',()=>{
  const s = student();
  const running = session(10,now,{status:'running',active_since:new Date(now-10*minute).toISOString(),
    accumulated_seconds:0,finished_at:null});
  s.sessions = [running];
  s.intervals = [{id:'active',session_id:running.id,started_at:running.started_at,ended_at:null}];
  const signals = ['Türkçe','Matematik','Fizik','Kimya','Biyoloji','Coğrafya'].map(subject=>({
    ...examSignal,key:'exam:deneme-3:'+subject,label:'TYT · '+subject,subject,courseId:undefined,
  }));
  const plan = coachPlan(s,today,now,{...defaults,rhythm:'light'},null,signals);
  assert.equal(plan.done,600);
  const result = weeklyAdditions(s,today,plan,coachBalance(s,today,plan.left).days,signals);
  assert.equal(result.length,5);
  assert.equal(new Set(result.map(item=>item.date)).size,5);
  assert.ok(result.every(item=>item.date>today && item.block.minutes===15));
});

test('weekly additions preserve a future review slot, skip unsuitable days and reserve one slot per signal',()=>{
  const s = student();
  s.topics = [topic()];
  s.topic_history = [{id:'learned',topic_id:'fonksiyon',old_mastery:1,new_mastery:2,changed_at:'2026-12-09T09:00:00Z'}];
  s.day_marks = [{id:'rest',mark_date:'2026-12-13',kind:'rest',revision:1,created_at:stamp,updated_at:stamp}];
  s.manual_study_entries = [{id:'manual',study_date:today,duration_seconds:50*60,subject:'Biyoloji',created_at:stamp}];
  s.tasks = [task('Süresiz',{plan_date:'2026-12-15',planned_minutes:0}),
    task('Yoğun gün',{plan_date:'2026-12-16',planned_minutes:90})];
  const signals = [topicSignal,examSignal,examSignal,schoolSignal];
  const plan = coachPlan(s,today,now,defaults,null,signals);
  assert.equal(plan.reviews[0].earliest,'2026-12-13');
  assert.ok(!plan.blocks.some(block=>block.topicId==='fonksiyon'));
  const {days} = coachBalance(s,today,plan.left);
  const before = structuredClone(days);
  const result = weeklyAdditions(s,today,plan,days,signals);
  assert.deepEqual(result.map(item=>[item.date,item.block.key,item.block.minutes]),[
    ['2026-12-14',topicSignal.key,20],['2026-12-17',examSignal.key,25],['2026-12-18',schoolSignal.key,25],
  ]);
  assert.deepEqual(days,before);
});
