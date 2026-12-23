import assert from 'node:assert/strict';
import test from 'node:test';
import {coachEvidence} from '../src/lib/coach-evidence';
import {emptyState, type AppState, type ExamRecord, type Task, type Topic} from '../src/lib/domain/types';
import {defaultModules, emptyEducation, type CourseExamResult} from '../src/lib/education';
import {previewExams} from '../src/lib/exam-preview';

const today = '2026-12-12', now = today + 'T12:00:00Z';
const [sample] = previewExams(today, now, 'synthetic-');
const sensitive = 'do-not-share';
function fixture(): AppState {
  return {...emptyState(true), authenticated: true, server_now: now, education: {
    ...emptyEducation(), can_commit: true,
    profile: {education_level: 'high_school', grade: 12, university_year: '', department: '', yks_goal: true,
      yks_track: 'sayisal', active_term_id: 'term', onboarding_completed_at: now, revision: 1, modules: {...defaultModules}},
    terms: [{id: 'term', name: 'Güz', academic_year: '2026', starts_on: null, ends_on: null, archived: false, revision: 1, created_at: now}],
    courses: [{id: 'school', name: 'Fizik', normalized_name: 'fizik', archived: false, context: 'school',
      exam: null, term_id: 'term', revision: 1, created_at: now, updated_at: now}],
  }};
}
function exam(id: string, date: string, wrong = 4, blank = 2): ExamRecord {
  const correct = 40 - wrong - blank;
  return {...sample, id, name: sensitive, notes: sensitive, exam_date: date, total_net: null, total_net_source: null,
    results: [{section_key: 'matematik', correct, wrong, blank, net: correct - wrong / 4}]};
}
function topic(id: string, mastery = 2): Topic {
  return {id, subject: 'Matematik', name: 'Denklemler', exam: 'TYT', mastery, parent_id: null, review_requested: false,
    source: sensitive, next_step: sensitive, notes: sensitive, revision: 1, updated_at: now};
}
function task(id: string, date: string): Task {
  return {id, subject: 'Fizik', course_id: 'school', topic_id: null, exam: null, title: sensitive, plan_date: date,
    resource: sensitive, completion_criteria: sensitive, notes: sensitive, progress: 0, difficulty: 'medium', priority: 'high',
    planned_minutes: 10, steps: [], weight_override: null, study_type: 'Tekrar', position: 0, revision: 1, created_at: now, updated_at: now};
}

test('uses compatible earlier counts, even for a partial total, without inventing the responsible topic', () => {
  const state = fixture();
  state.exams = [exam('latest', today), exam('prior', '2026-12-01', 3, 0),
    {...exam('changed', '2026-12-11', 15), format_snapshot: {...sample.format_snapshot, wrong_divisor: 3}},
    exam('future', '2026-12-13'), exam('old', '2026-09-01')];
  state.topics = [topic('candidate')];
  Object.assign(state,{journal_entries:[{id: 'note', journal_date: today, original_text: sensitive, structured_fields: {},
    ai_shared_fields: [], exclude_from_analysis: false, revision: 1, created_at: now, updated_at: now}]});
  const original = structuredClone(state);
  const signals = coachEvidence(state, today);
  assert.deepEqual(state, original);
  const [first] = signals;
  assert.equal(first.examId, 'latest');
  assert.equal(first.exam, 'TYT');
  assert.equal(first.subject, 'Matematik');
  assert.equal(first.topicId, undefined);
  assert.match(first.evidence, /2 deneme.*40 soru.*4 yanlış, 2 boş.*3 yanlış, 0 boş/);
  assert.doesNotMatch(JSON.stringify(signals), /do-not-share/);
  assert.deepEqual(signals.map(item => item.kind), ['exam', 'topic']);
});

test('a single result is labelled and blanks, missing answers, invalid counts and previews do not manufacture weaknesses', () => {
  const state = fixture();
  state.exams = [exam('latest', today, 0, 5), exam('older', '2026-09-01')];
  assert.match(coachEvidence(state, today)[0].evidence, /Tek deneme.*0 yanlış, 5 boş/);
  for (const record of [exam('blank', today, 0, 40), exam('perfect', today, 0, 0), exam('invalid', today, 42),
    exam('__chart_preview__demo', today), exam('old', '2026-09-13'), exam('future', '2026-12-13'),
    {...exam('total', today), total_net: 35, results: []}]) {
    state.exams = [record];
    assert.deepEqual(coachEvidence(state, today), []);
  }
  state.exams = [exam('boundary', '2026-09-14')];
  assert.equal(coachEvidence(state, today).length, 1);
  state.exams.push(exam('perfect', today, 0, 0));
  assert.deepEqual(coachEvidence(state, today), []);
});

test('net-only branch differences preserve zero, distinguish subjects and never infer mistake counts or the exam type', () => {
  const state = fixture();
  function branch(id: string, date: string, label: string, questions: number, net: number): ExamRecord {
    return {...sample, id, exam_date: date, format_code: 'BRANCH', total_net: net,
      format_snapshot: {...sample.format_snapshot, code: 'BRANCH', total_questions: questions,
        sections: [{key: 'branch', label, question_count: questions}]},
      results: [{section_key: 'branch', correct: null, wrong: null, blank: null, net}]};
  }
  state.exams = [branch('latest', today, 'Fizik', 10, 0), branch('long', '2026-12-11', 'Fizik', 20, 9),
    branch('other', '2026-12-11', 'Kimya', 10, 8)];
  assert.deepEqual(coachEvidence(state, today), []);
  state.exams.push(branch('prior', '2026-12-10', 'FİZİK', 10, 4.25));
  const [signal] = coachEvidence(state, today);
  assert.equal(signal.exam, null);
  assert.match(signal.evidence, /4,25 net.*0 net/);
  assert.doesNotMatch(signal.evidence, /yanlış|boş/);
});

test('profile and module switches, authentic state, calendar dates and topic visibility are honored', () => {
  const state = fixture();
  state.topics = [topic('active'), topic('seed', 0), {...topic('hidden'), subject: 'Tarih'},
    {...topic('future'), subject: 'Türkçe', updated_at: today + 'T23:30:00Z'}];
  state.exams = [exam('recent', today)];
  state.education!.profile!.modules.results = false;
  assert.deepEqual(coachEvidence(state, today).map(item => item.topicId), ['active']);
  state.education!.profile!.yks_goal = false;
  state.education!.profile!.modules.results = true;
  assert.deepEqual(coachEvidence(state, today), []);
  delete state.education;
  assert.equal(coachEvidence(state, today).length, 2);
  assert.deepEqual(coachEvidence(state, '2026-02-30'), []);
  assert.deepEqual(coachEvidence({...state, authenticated: false}, today), []);
  assert.deepEqual(coachEvidence({...state, configured: false}, today), []);
});

test('marked topics outrank in-progress ones, without duplicating linked plans or flooding one subject', () => {
  const state = fixture();
  state.topics = [topic('plain'), {...topic('star', 4), review_requested: true}, ...Array.from({length: 12},
    (_, index) => ({...topic(String(index), 1), subject: 'Ders ' + index, name: 'Başlık ' + index}))];
  const signals = coachEvidence(state, today);
  assert.equal(signals.length, 8);
  assert.equal(signals[0].topicId, 'star');
  assert.equal(signals.filter(item => item.subject === 'Matematik').length, 1);
  state.tasks = [{...task('planned', '2026-12-14'), course_id: null, topic_id: 'star'}];
  assert.ok(coachEvidence(state, today).every(item => item.topicId !== 'star'));
});

test('active school courses preserve native grades, compare only matching scales/types and distinguish zero from missing', () => {
  const state = fixture(), education = state.education!;
  education.profile!.yks_goal = false;
  const result = (date: string, score: number, scale: number): CourseExamResult => ({
    id: date, exam_date: date, score, scale, assessment_type: 'Yazılı', assessment_name: sensitive, term_id: 'term',
    course_id: 'school', course_name: 'Fizik', revision: 1, created_at: now, updated_at: now,
  });
  education.results = [result(today, 0, 20), result('2026-12-10', 84, 100),
    {...result('2026-12-09', 18, 20), assessment_type: 'Ödev'}, result('2026-12-08', 12, 20)];
  const [signal] = coachEvidence(state, today);
  assert.equal(signal.courseId, 'school');
  assert.match(signal.evidence, /2 sonuç.*12 \/ 20.*0 \/ 20/);
  assert.doesNotMatch(signal.evidence, /18 \/|84 \/|net|do-not-share/);
  education.profile!.modules.results = false;
  assert.deepEqual(coachEvidence(state, today), []);
});

test('course backlog respects expiry, completion, term dates and module visibility', () => {
  const state = fixture(), education = state.education!;
  education.profile!.yks_goal = false;
  state.tasks = [task('prior', '2026-12-10'), task('expired', '2026-12-09'), task('future', '2026-12-13'),
    {...task('done', today), steps: [{id: 'step', title: sensitive, completed: true}]}];
  const [signal] = coachEvidence(state, today);
  assert.match(signal.evidence, /1 açık görev.*1 görev.*devretti/);
  assert.doesNotMatch(JSON.stringify(signal), /do-not-share/);
  education.terms[0].ends_on = '2026-12-11';
  assert.deepEqual(coachEvidence(state, today), []);
  education.terms[0].ends_on = null;
  education.profile!.modules.tasks = false;
  assert.deepEqual(coachEvidence(state, today), []);
});
