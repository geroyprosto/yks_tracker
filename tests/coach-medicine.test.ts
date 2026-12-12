import assert from 'node:assert/strict';
import test from 'node:test';
import catalogData from '../src/lib/catalogs/klu-medicine-2026.json';
import {coachMedicine, medicineCoachScope} from '../src/lib/coach-medicine';
import {blockFields, signalBlock} from '../src/lib/coach-plan';
import {emptyState, type AppState} from '../src/lib/domain/types';
import {defaultModules, emptyEducation} from '../src/lib/education';
import {emptyMedicine, type MedicineCatalog, type MedicineProgress, type MedicineState} from '../src/lib/medicine';

const catalog = catalogData as MedicineCatalog;
const academic = '2026-2027';
const committee = catalog.units.find(u=>u.id==='d1-k1')!;
const [first,second,third] = committee.topics;
const keg = catalog.units.find(u=>u.id==='d1-keg')!.topics[0];
const internship = catalog.units.find(u=>u.id==='d4-s1')!.topics[0];

function fixture():AppState {
  return {...emptyState(true),authenticated:true,education:{...emptyEducation(),can_commit:true,profile:{
    education_level:'university',yks_goal:false,grade:null,university_year:'1',department:'Tıp',
    yks_track:'undecided',revision:1,active_term_id:null,onboarding_completed_at:'2026-10-01T00:00:00Z',
    modules:{...defaultModules,results:false},
  }}};
}
function progress(topic_id:string, mastery:number, review_requested=false, academic_year=academic):MedicineProgress {
  return {topic_id,academic_year,mastery,review_requested,notes:'gizli içerik',revision:1};
}
function medicine(...rows:MedicineProgress[]):MedicineState {
  return {...emptyMedicine(),profile:{active_year:1,academic_year:academic,enabled:true,
    catalog_version:catalog.version,revision:1},progress:rows};
}

test('explicit reviews outrank study stages, with no personal notes or unrelated database ids',()=>{
  const state = fixture();
  const records = medicine(progress(first.id,2),progress(second.id,1),progress(third.id,4,true));
  const original = structuredClone(records);
  const scope = medicineCoachScope(state,records);
  const signals = coachMedicine(scope,catalog);
  assert.deepEqual(records,original);
  assert.deepEqual(signals.map(s=>s.key),['medicine:'+third.id,'medicine:'+second.id]);
  const [review,studying] = signals;
  assert.equal(review.label,third.name);
  assert.equal(review.subject,third.subject);
  assert.equal(review.kind,'topic');
  assert.equal(review.exam,null);
  assert.match(review.evidence,/Dönem 1 · Kurul 1/);
  assert.ok(review.evidence.includes(committee.name));
  assert.match(review.evidence,/Hâkimim · Tekrar listende/);
  assert.match(studying.evidence,/Çalışıyorum/);
  assert.notEqual(studying.advice,review.advice);
  assert.deepEqual(scope?.stages.get(third.id),{mastery:4,review_requested:true});
  assert.doesNotMatch(JSON.stringify(signals),/gizli içerik|topicId|courseId/);
  const fields = blockFields(state,signalBlock(review,20));
  assert.equal(fields.topic_id,null);
  assert.equal(fields.course_id,null);
  assert.ok(!JSON.stringify(fields).includes(third.id));
});

test('switching the active year or academic year can only surface matching records',()=>{
  const state = fixture();
  const records = medicine(progress(keg.id,3),progress(internship.id,2,true),progress(first.id,1,true,'2027-2028'));
  const read = ()=>coachMedicine(medicineCoachScope(state,records),catalog);
  assert.deepEqual(read().map(s=>s.label),[keg.name]);
  assert.match(read()[0].evidence,/KEG.*Tekrar ediyorum/);
  records.profile!.active_year = 4;
  assert.deepEqual(read().map(s=>s.label),[internship.name]);
  assert.match(read()[0].evidence,/Dönem 4 · Staj.*İlk çalışma tamamlandı/);
  records.profile!.academic_year = '2027-2028';
  assert.deepEqual(read(),[]);
  records.profile!.active_year = 1;
  assert.deepEqual(read().map(s=>s.label),[first.name]);
});

test('an inactive, unrelated or unverified profile never requires a catalog',()=>{
  const state = fixture(), records = medicine(progress(first.id,1));
  assert.equal(medicineCoachScope(state,emptyMedicine()),null);
  assert.equal(medicineCoachScope({...state,configured:false},records),null);
  assert.equal(medicineCoachScope({...state,authenticated:false},records),null);
  for (const patch of [{enabled:false},{catalog_version:'old'},{active_year:5},{academic_year:'2026-2028'}]) {
    assert.equal(medicineCoachScope(state,{...records,profile:{...records.profile!,...patch}}),null);
  }
  state.education!.needs_onboarding = true;
  assert.equal(medicineCoachScope(state,records),null);
  state.education!.needs_onboarding = false;
  state.education!.profile!.education_level = 'high_school';
  assert.equal(medicineCoachScope(state,records),null);
});

test('no invented work from unstarted, finished, invalid or unmatched topics and unavailable catalogs',()=>{
  const state = fixture();
  const inactive = medicine(progress(first.id,0),progress(second.id,4),progress(third.id,5,true));
  assert.equal(medicineCoachScope(state,inactive),null);
  const scope = medicineCoachScope(state,medicine(progress('d1-k1-unknown',2),progress(first.id,0,true)));
  assert.deepEqual(coachMedicine(scope,null),[]);
  assert.deepEqual(coachMedicine(scope,{...catalog,version:'unrelated'}),[]);
  assert.deepEqual(coachMedicine(null,catalog),[]);
  const oversized = {...first,subject:'A'.repeat(180)};
  const signals = coachMedicine(scope,{...catalog,units:[{...committee,topics:[oversized]}]});
  assert.equal(signals.length,1);
  assert.equal(signals[0].subject.length,120);
  assert.match(signals[0].evidence,/Başlanmadı · Tekrar listende/);
});
