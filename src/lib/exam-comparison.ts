import type {ExamRecord} from './domain/types';
import {examValue} from './exam-analysis';

export type BranchSeries = {value: string; label: string; exams: ExamRecord[]};

function branchName(exam: ExamRecord) {
  return exam.format_snapshot.sections.find(section => section.key === 'branch')?.label.trim().replace(/\s+/gu, ' ') ?? '';
}

function branchKey(exam: ExamRecord) {
  const subject = branchName(exam).toLocaleLowerCase('tr-TR');
  const {total_questions, wrong_divisor} = exam.format_snapshot;
  return JSON.stringify([subject, total_questions, wrong_divisor]);
}

/** A raw branch net is only meaningful for the same subject and scoring scale. */
export function branchSeries(exams: readonly ExamRecord[]): BranchSeries[] {
  const groups = new Map<string, BranchSeries>();
  const sizes = new Map<string, number>();
  const rules = new Map<string, number>();
  for (const exam of exams) {
    if (exam.format_code !== 'BRANCH' || !branchName(exam)) continue;
    const value = branchKey(exam);
    if (!groups.has(value)) {
      const label = branchName(exam);
      const subject = label.toLocaleLowerCase('tr-TR');
      const scale = JSON.stringify([subject, exam.format_snapshot.total_questions]);
      sizes.set(subject, (sizes.get(subject) ?? 0) + 1);
      rules.set(scale, (rules.get(scale) ?? 0) + 1);
      groups.set(value, {value, label, exams: []});
    }
    groups.get(value)!.exams.push(exam);
  }
  for (const group of groups.values()) {
    const subject = group.label.toLocaleLowerCase('tr-TR');
    const {total_questions, wrong_divisor} = group.exams[0].format_snapshot;
    if (sizes.get(subject)! > 1) group.label += ` · ${total_questions} soru`;
    if (rules.get(JSON.stringify([subject, total_questions]))! > 1) group.label += ` · ${wrong_divisor} yanlış`;
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'tr', {numeric: true}));
}

/** Default to the newest branch represented in the selected range, without changing an explicit choice. */
export function activeBranchSeries(groups: BranchSeries[], value: string, start: string, end: string) {
  const selected = groups.find(group => group.value === value);
  if (selected) return selected;
  let newest: BranchSeries | undefined;
  let latestDate = '';
  for (const group of groups) {
    for (const exam of group.exams) {
      if (exam.exam_date >= start && exam.exam_date <= end && exam.exam_date > latestDate) {
        newest = group;
        latestDate = exam.exam_date;
      }
    }
  }
  return newest ?? groups[0];
}

function sameScale(a: ExamRecord, b: ExamRecord) {
  const left = a.format_snapshot;
  const right = b.format_snapshot;
  return a.format_code === b.format_code && left.total_questions === right.total_questions &&
    left.wrong_divisor === right.wrong_divisor &&
    (a.format_code !== 'BRANCH' || Boolean(branchName(a)) && branchKey(a) === branchKey(b)) &&
    left.sections.length === right.sections.length && left.sections.every(section =>
      right.sections.some(other => other.key === section.key && other.question_count === section.question_count));
}

export function comparableExams(exams: readonly ExamRecord[], section: string) {
  const ordered = exams.filter(exam => examValue(exam, section, 'net') !== null)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.created_at.localeCompare(b.created_at)).reverse();
  return ordered.filter(exam => sameScale(ordered[0], exam));
}

export function compareNets(latest: ExamRecord, prior: ExamRecord) {
  if (!sameScale(latest, prior)) return [];
  const sections = latest.format_code === 'BRANCH' ? [] : latest.format_snapshot.sections;
  return [{key: 'total', label: 'Toplam net'}, ...sections].map(({key, label}) => {
    const before = examValue(prior, key, 'net');
    const after = examValue(latest, key, 'net');
    return {key, label, before, after, change: before === null || after === null ? null : after - before};
  }).filter(row => row.before !== null || row.after !== null);
}
