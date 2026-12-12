import assert from 'node:assert/strict';
import test from 'node:test';
import {answerCoach} from '../src/lib/coach-answers';
import type {CoachSignal} from '../src/lib/coach-evidence';
import {coachPlan,defaults} from '../src/lib/coach-plan';
import {coachWeek} from '../src/lib/coach-week';
import {emptyState,type AppState} from '../src/lib/domain/types';

const today='2026-12-12';
const stamp=today+'T10:00:00Z';
const now=Date.parse(stamp);
const state:AppState={...emptyState(true),authenticated:true,server_now:stamp};
const signals:CoachSignal[]=(['TYT','AYT'] as const).map(exam=>({
  exam,subject:'Matematik',label:exam+' · Matematik',evidence:'Son denemede 1 yanlış.',advice:'Yanlış soruyu yeniden çöz.',kind:'exam',key:exam,
}));
const plan=coachPlan(state,today,now,defaults,null,signals);
const week=coachWeek(state,today,now);
const ask=(text:string)=>answerCoach(text,plan,week,signals,2);

test('Turkish time, pace and focus requests propose a change with no side effects',()=>{
  assert.equal(ask('40 dakikam var').change?.minutes,40);
  assert.equal(ask('1 saatim var').change?.minutes,60);
  assert.equal(ask('Bir buçuk saatim var').change?.minutes,90);
  assert.equal(ask('1 saat 20 dk ayırabilirim').change?.minutes,80);
  assert.deepEqual(ask('Yorgunum, yarım saat tekrar').change,{minutes:30,rhythm:'light',focus:'recall'});
  assert.equal(ask('15 dk yanlış analizi').change?.focus,'exam');
  for(const question of ['-2 dakika','0 dk','999 dk','1,5 saat','2.5 dk']) assert.equal(ask(question).change,undefined);
  assert.equal(plan.checkIn,null);
  assert.equal(state.tasks.length,0);
});

test('day count distinguishes study from countdown, respects modules and never picks an unrelated review',()=>{
  assert.equal(ask('Bu hafta kaç gün çalıştım?').focus,'progress');
  const disabled={...week,enabled:{...week.enabled,results:false}};
  assert.equal(answerCoach('Denemelerim nasıl?',plan,disabled,signals,0).focus,'priorities');
  const s:AppState={...state,topics:[{id:'id',name:'Kümeler',exam:'TYT',subject:'Matematik',parent_id:null,
    mastery:2,review_requested:true,notes:'',next_step:'',source:'',updated_at:stamp,revision:1}]};
  const due=coachPlan(s,today,now,defaults,null,[]);
  assert.match(answerCoach('TYT tekrar',due,week,[],0).message,/Kümeler/);
  assert.doesNotMatch(answerCoach('AYT tekrar',due,week,[],0).message,/Kümeler/);
});

test('answers respect selected exam, workload evidence, available totals and lack of data',()=>{
  assert.match(ask('AYT Matematik denemelerim nasıl?').message,/AYT · Matematik/);
  assert.doesNotMatch(ask('AYT Matematik denemelerim nasıl?').message,/TYT/);
  assert.equal(ask('yetişmeyen görevlerim var').focus,'workload');
  assert.match(ask('yetişmeyen görevlerim var').message,/2 taşıma/);
  assert.match(ask('Şimdi ne çalışayım?').message,/TYT/);
  assert.match(ask('Bu hafta nasıl ilerledim?').message,/henüz süre kaydın yok/);
  assert.match(ask('Hedefime ne kadar kaldı?').message,/henüz süre kaydın yok/);
  assert.match(ask('Hava nasıl?').message,/yanıtlayamadım/);
  assert.equal(answerCoach('15 dk çalışayım',{...plan,rest:true},week,signals,0).change,undefined);
  assert.match(answerCoach('sınava kaç gün kaldı',{...plan,daysLeft:20},week,signals,0).message,/20 gün/);
});
