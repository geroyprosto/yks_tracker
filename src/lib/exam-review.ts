import type {ExamRecord, ExamSectionFormat, Topic} from './domain/types';
import {comparableExams} from './exam-comparison';
import {normalizeSearchText} from './search-text';
import {isExcludedTytSubject} from './topic-visibility';

function sectionCounts(exam: ExamRecord, section: ExamSectionFormat) {
  const result = exam.results.find(row => row.section_key === section.key);
  if (!result) return null;
  const {correct, wrong, blank} = result;
  if (correct === null || wrong === null || blank === null || !section.question_count ||
    ![correct, wrong, blank].every(value => Number.isInteger(value) && value >= 0) ||
    correct + wrong + blank !== section.question_count) return null;
  return {...section, correct, wrong, blank};
}

export type ReviewSection = NonNullable<ReturnType<typeof sectionCounts>>;

export function examReview(exam: ExamRecord) {
  const sections = exam.format_snapshot.sections;
  const rows = sections.map(section => sectionCounts(exam, section))
    .filter((row): row is ReviewSection => row !== null)
    .sort((a, b) => b.wrong - a.wrong || b.blank - a.blank);
  const totals = rows.reduce((sum, row) => ({
    correct: sum.correct + row.correct, wrong: sum.wrong + row.wrong, blank: sum.blank + row.blank,
  }), {correct: 0, wrong: 0, blank: 0});
  return {rows, totals, missing: sections.length - rows.length};
}

/** A partial exam can still have a comparable section even when its total is missing. */
export function previousSection(exam: ExamRecord, section: ReviewSection, archive: ExamRecord[]) {
  const earlier = archive.filter(item => item.id !== exam.id && (item.exam_date < exam.exam_date ||
    (item.exam_date === exam.exam_date && item.created_at < exam.created_at)));
  const [, ...prior] = comparableExams([exam, ...earlier], section.key);
  for (const candidate of prior) {
    const counts = sectionCounts(candidate, section);
    if (counts) return {exam: candidate, counts};
  }
  return null;
}

function subjectName(label: string) {
  return normalizeSearchText(label).replace(/^temel matematik$/, 'matematik');
}

/** Unqualified branch names may refer to both exams. Let the student choose the actual topic. */
export function reviewTopics(format: ExamRecord['format_code'], label: string, topics: Topic[]) {
  const subject = normalizeSearchText(label);
  const prefix = format === 'BRANCH' ? subject.match(/^(tyt|ayt)[\s·:\-]+/) : null;
  const exam = format === 'TYT' ? 'TYT' : format === 'AYT_SAYISAL' ? 'AYT' : prefix?.[1].toUpperCase();
  const name = subjectName(subject.slice(prefix?.[0].length ?? 0));
  return topics.filter(topic => (!exam || topic.exam === exam) &&
    !(topic.exam === 'TYT' && isExcludedTytSubject(topic.subject)) && subjectName(topic.subject) === name)
    .sort((a, b) => Number(b.review_requested) - Number(a.review_requested) || a.name.localeCompare(b.name, 'tr'));
}

export function reviewPrompt(row: ReviewSection) {
  if (row.blank === row.question_count) return 'Tüm sorular boş görünüyor. Cevaplarını girmediysen önce deneme kaydını tamamla.';
  if (row.wrong && row.wrong >= row.blank) return 'Yanlışlarını çözüme bakmadan yeniden çöz. Çözümden farklı yaptığın ilk adımı bul ve nedenini not et.';
  if (row.blank) return 'Boş bıraktığın soruları süre tutmadan tekrar dene. Başlayamadığın soruların konusunu belirle.';
  return 'Bu derste tüm soruları doğru yanıtladın.';
}
