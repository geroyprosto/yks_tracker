import assert from 'node:assert/strict';
import test from 'node:test';
import type {ExamRecord, Topic} from '../src/lib/domain/types';
import {examReview, previousSection, reviewPrompt, reviewTopics} from '../src/lib/exam-review';
import {previewExams} from '../src/lib/exam-preview';

const [sample] = previewExams('2026-12-01', '2026-12-01T10:00:00Z', 'review-');
const current: ExamRecord = {...sample, exam_date: '2026-12-01', total_net: null, total_net_source: null, results: [
  {section_key: 'turkce', correct: 40, wrong: 0, blank: 0, net: 40},
  {section_key: 'tarih', correct: 0, wrong: 0, blank: 5, net: 0},
  {section_key: 'fizik', correct: 2, wrong: 4, blank: 1, net: 1},
  {section_key: 'kimya', correct: 2, wrong: 2, blank: 3, net: 1.5},
  {section_key: 'matematik', correct: null, wrong: null, blank: null, net: 7},
  {section_key: 'din', correct: 3, wrong: 1, blank: null, net: 2.75},
  {section_key: 'cografya', correct: 3, wrong: 2, blank: 4, net: 2.5},
]};

test('review counts only consistent answers, keeps true zeros and separates all-blank from missing subjects', () => {
  const {rows, totals, missing} = examReview(current);
  assert.deepEqual(totals, {correct: 44, wrong: 6, blank: 9});
  assert.deepEqual(rows.map(row => row.key), ['fizik', 'kimya', 'tarih', 'turkce']);
  assert.equal(missing, 5);
  assert.match(reviewPrompt(rows[0]), /çözüme bakmadan/);
  assert.match(reviewPrompt(rows[1]), /süre tutmadan/);
  assert.match(reviewPrompt(rows[2]), /Tüm sorular boş/);
  assert.match(reviewPrompt(rows[3]), /tüm soruları doğru/);
  assert.equal(examReview(sample).rows.length, 0);
});

test('previous section chooses the nearest earlier compatible counts even on a partial exam', () => {
  const section = examReview(current).rows[0];
  const earlier = {...current, id: 'earlier', exam_date: '2026-11-26'};
  const nearest = {...current, id: 'nearest', created_at: '2026-12-01T08:45:00Z'};
  const mismatch = {...nearest, id: 'different', created_at: '2026-12-01T09:00:00Z',
    format_snapshot: {...nearest.format_snapshot, wrong_divisor: 3}};
  const archive = [current, earlier, mismatch, {...current, id: 'future', exam_date: '2026-12-02'},
    {...sample, id: 'net', exam_date: '2026-11-30'}, {...current, id: 'tied'}];
  assert.equal(previousSection(current, section, archive)?.exam.id, earlier.id);
  assert.equal(previousSection(current, section, [...archive, nearest])?.exam.id, nearest.id);
  assert.equal(previousSection(current, section, [mismatch]), null);
});

test('branch comparisons never cross subjects or question counts', () => {
  function branch(label: string, count: number, date: string): ExamRecord {
    return {...current, id: label + count + date, exam_date: date, format_code: 'BRANCH',
      format_snapshot: {...current.format_snapshot, code: 'BRANCH', total_questions: count,
        sections: [{key: 'branch', label, question_count: count}]},
      results: [{section_key: 'branch', correct: count - 2, wrong: 2, blank: 0, net: count - 2.5}]};
  }
  const latest = branch('Fizik', 10, '2026-11-27');
  const earlier = branch('FİZİK', 10, '2026-11-20');
  const section = examReview(latest).rows[0];
  assert.equal(previousSection(latest, section, [
    branch('Kimya', 10, '2026-11-26'), branch('Fizik', 20, '2026-11-25'), earlier,
  ])?.exam.id, earlier.id);
});

test('topic options respect exam, explicit branch names, review list priority and hidden TYT subjects', () => {
  function topic(id: string, exam: Topic['exam'], subject: string, review = false): Topic {
    return {id, exam, subject, name: id, review_requested: review, parent_id: null, mastery: 0, notes: '',
      source: '', next_step: '', revision: 1, updated_at: current.updated_at};
  }
  const topics = [topic('b', 'TYT', 'Matematik'), topic('a', 'AYT', 'Matematik'),
    topic('c', 'TYT', 'Matematik', true), topic('d', 'TYT', 'Tarih')];
  const ids = (format: ExamRecord['format_code'], label: string) => reviewTopics(format, label, topics).map(row => row.id);
  assert.deepEqual(ids('TYT', 'Temel Matematik'), ['c', 'b']);
  assert.deepEqual(ids('BRANCH', ' AYT - MATEMATİK '), ['a']);
  assert.deepEqual(ids('BRANCH', 'Matematik'), ['c', 'a', 'b']);
  assert.deepEqual(ids('TYT', 'Tarih'), []);
  assert.deepEqual(ids('AYT_SAYISAL', 'Fizik'), []);
});
