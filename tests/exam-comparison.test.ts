import assert from 'node:assert/strict';
import test from 'node:test';
import type {ExamRecord} from '../src/lib/domain/types';
import {examRangeError, examSeries} from '../src/lib/exam-analysis';
import {activeBranchSeries, branchSeries, comparableExams, compareNets} from '../src/lib/exam-comparison';
import {previewExams, previewExamFormats} from '../src/lib/exam-preview';

const [oldest, prior, latest, , ayt] = previewExams('2026-12-10', '2026-12-10T06:00:00Z', 'test');

function branch(id: string, date: string, subject: string, questions: number, wrongDivisor = 4): ExamRecord {
  const format = previewExamFormats.find(item => item.code === 'BRANCH')!;
  return {
    ...latest, id, exam_date: date, format_code: 'BRANCH', total_net: 10, results: [],
    format_snapshot: {...format, total_questions: questions, wrong_divisor: wrongDivisor,
      sections: [{key: 'branch', label: subject, question_count: questions}]},
  };
}

test('branch groups keep subjects and scales separate and preserve a chosen series', () => {
  const short = branch('short', '2026-09-01', 'Fizik', 10);
  const full = branch('full', '2026-09-20', 'Fizik', 20);
  const older = branch('older', '2026-08-24', ' FİZİK  ', 20);
  const math = branch('math', '2026-08-30', 'Matematik', 20);
  const groups = branchSeries([short, full, older, math, latest]);
  assert.deepEqual(groups.map(group => group.label), ['Fizik · 10 soru', 'Fizik · 20 soru', 'Matematik']);
  assert.deepEqual(groups[1].exams, [full, older]);
  assert.equal(activeBranchSeries(groups, '', '2026-08-01', '2026-08-31'), groups[2]);
  assert.equal(activeBranchSeries(groups, 'removed', '2026-09-01', '2026-09-30'), groups[1]);
  assert.equal(activeBranchSeries(groups, groups[0].value, '2026-09-01', '2026-09-30'), groups[0]);
  assert.equal(activeBranchSeries([], '', '2026-09-01', '2026-09-30'), undefined);
  const differentRule = branch('other', '2026-08-24', 'Fizik', 20, 3);
  assert.deepEqual(comparableExams([short, older, math, full, differentRule], 'total'), [full, older]);
  assert.equal(branchSeries([full, differentRule]).length, 2);
  assert.deepEqual(compareNets(short, full), []);
  assert.deepEqual(compareNets(full, math), []);
});

test('comparison uses exam day then creation time, skips missing nets, and never mutates the archive', () => {
  const second = {...latest, id: 'second', created_at: '2026-12-10T09:30:00Z'};
  const skipped = {...latest, id: 'skipped', exam_date: '2026-12-09', total_net: null};
  const records = [latest, skipped, oldest, second, prior];
  assert.deepEqual(comparableExams(records, 'total'), [second, latest, prior, oldest]);
  assert.deepEqual(comparableExams(records, 'matematik'), [skipped, second, latest, prior, oldest]);
  assert.deepEqual(records, [latest, skipped, oldest, second, prior]);
  assert.deepEqual(compareNets(latest, ayt), []);
  assert.deepEqual(compareNets(latest, {...prior, format_snapshot: {...prior.format_snapshot,
    sections: prior.format_snapshot.sections.map(section => ({...section, question_count: 12}))}}), []);
});

test('aligns results by key and retains zero, negative, unchanged and missing values', () => {
  const first = {...prior, total_net: null, results: [
    {...prior.results[1], net: 0}, {...prior.results[0], net: 1}, {...prior.results[2], net: 0},
  ]};
  const last = {...latest, total_net: 0, results: [
    {...latest.results[0], net: -0.25}, {...latest.results[1], net: 2.5},
    {...latest.results[2], net: 0}, {...latest.results[3], net: 1},
  ]};
  const rows = compareNets(last, first);
  assert.deepEqual(rows.map(row => [row.key, row.before, row.after, row.change]), [
    ['total', null, 0, null], ['turkce', 1, -0.25, -1.25], ['tarih', 0, 2.5, 2.5],
    ['cografya', 0, 0, 0], ['felsefe', null, 1, null],
  ]);
  assert.deepEqual(comparableExams([last, first], 'total'), [last]);
  assert.deepEqual(comparableExams([last, first], 'felsefe'), [last]);
  assert.deepEqual(comparableExams([last, first], 'fizik'), []);
});

test('custom ranges reject invalid dates and collapse years of missing periods without losing recorded nets', () => {
  assert.ok(examRangeError('', '2026-09-03'));
  assert.ok(examRangeError('2026-09-04', '2026-09-03'));
  assert.ok(examRangeError('2026-02-29', '2026-03-01'));
  assert.equal(examRangeError('2024-02-29', '2024-02-29'), '');
  for (const grouping of ['week', 'month'] as const) {
    const options = {format: 'TYT', publisher: '', section: 'total', measure: 'net' as const, grouping,
      start: '0002-01-01', end: '9999-12-31'};
    const points = examSeries([latest, {...prior, exam_date: '9999-12-31'}], options);
    assert.deepEqual(points.map(point => point.value), [null, latest.total_net, null, prior.total_net]);
    assert.equal(points[2].label, '…');
    assert.deepEqual(examSeries([latest], {...options, end: '10000-01-01'}), []);
  }
});
