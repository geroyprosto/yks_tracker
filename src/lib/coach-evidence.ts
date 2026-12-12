import type {AppState, ExamRecord, Topic} from './domain/types';
import {branchSeries, comparableExams} from './exam-comparison';
import {examReview, previousSection, reviewPrompt, type ReviewSection} from './exam-review';
import {taskCompletion} from './progress';
import {normalizeSearchText} from './search-text';
import {isRetainedTask} from './task-lifetime';
import {isExcludedTytSubject} from './topic-visibility';
import {formatDay, localDate, masteryLabels} from './ui';
import {addCalendarDays} from './yks-countdown';

export type CoachSignal = {
  key: string;
  label: string;
  evidence: string;
  advice: string;
  subject: string;
  exam: 'TYT' | 'AYT' | null;
  examId?: string;
  schoolResult?: boolean;
  topicId?: string;
  courseId?: string;
  kind: 'exam' | 'topic' | 'course';
};

type Candidate = {signal: CoachSignal; priority: number; date: string; count: number};
const number = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2});
const dateLabel = (date: string) => formatDay(date, {day: 'numeric', month: 'short', year: 'numeric'});
const subjectKey = (subject: string) => normalizeSearchText(subject).replace(/^temel matematik$/, 'matematik');
const recent = (date: string, start: string, today: string) =>
  date >= start && date <= today && addCalendarDays(date, 0) === date;
const newest = (a: Pick<ExamRecord, 'exam_date' | 'created_at'>, b: Pick<ExamRecord, 'exam_date' | 'created_at'>) =>
  b.exam_date.localeCompare(a.exam_date) || b.created_at.localeCompare(a.created_at);

function examContext(record: ExamRecord, label: string) {
  const prefix = record.format_code === 'BRANCH' ? label.match(/^(TYT|AYT)[\s·:-]+/i) : null;
  const exam: CoachSignal['exam'] = record.format_code === 'TYT' || prefix?.[1].toUpperCase() === 'TYT' ? 'TYT'
    : record.format_code === 'AYT_SAYISAL' || prefix ? 'AYT' : null;
  const name = label.slice(prefix?.[0].length ?? 0).trim();
  const subject = subjectKey(name) === 'matematik' ? 'Matematik' : name;
  return {exam, subject, label: [exam ?? 'Branş', subject].join(' · ')};
}

function answerSummary(row: ReviewSection) {
  return `${row.wrong} yanlış, ${row.blank} boş`;
}

function examCandidates(state: AppState, start: string, today: string): Candidate[] {
  const track = state.education?.profile?.yks_track;
  const records = state.exams.filter(row => !row.id.startsWith('__chart_preview__') && recent(row.exam_date, start, today)).sort(newest);
  const groups = [records.filter(row => row.format_code === 'TYT'), records.filter(row => row.format_code === 'AYT_SAYISAL'),
    ...branchSeries(records).map(group => group.exams)];
  const candidates: Candidate[] = [];
  for (const group of groups) {
    const latest = group[0];
    if (!latest) continue;
    const {rows} = examReview(latest);
    for (const section of latest.format_snapshot.sections) {
      const context = examContext(latest, section.label);
      const {exam, subject} = context;
      if (!subject || !section.question_count) continue;
      if (latest.format_code === 'AYT_SAYISAL' && (track === 'sozel' || track === 'dil' ||
        track === 'esit_agirlik' && subject !== 'Matematik')) continue;
      const course = exam && state.education?.courses.find(item => item.context === 'yks' && !item.archived &&
        item.exam === exam && subjectKey(item.catalog_subject ?? item.name) === subjectKey(subject));
      const base = {key: `exam:${latest.id}:${section.key}`, kind: 'exam' as const, examId: latest.id,
        ...context, ...(course ? {courseId: course.id} : {})};
      const date = latest.exam_date;
      const row = rows.find(item => item.key === section.key);
      if (row) {
        // Untouched fields in the editor can create an entirely blank section.
        if (row.blank === row.question_count || !(row.wrong || row.blank)) continue;
        const earlier = previousSection(latest, row, group);
        const prior = earlier && earlier.counts.blank !== row.question_count ? earlier : null;
        const repeatedWrong = Boolean(row.wrong && prior?.counts.wrong);
        const repeatedBlank = Boolean(row.blank && prior?.counts.blank);
        const evidence = `${prior ? '2 deneme' : 'Tek deneme'} · ${row.question_count} soru · ${dateLabel(date)} · ${answerSummary(row)}.` +
          (prior ? ` Önceki sonuç · ${dateLabel(prior.exam.exam_date)} · ${answerSummary(prior.counts)}.` : '');
        const advice = repeatedWrong
          ? 'İki denemedeki yanlışlarını yeniden çöz. Aynı adımda takıldıklarını ayır ve nedenini deneme notuna yaz.'
          : repeatedBlank && !row.wrong
            ? 'İki denemedeki boşları süre tutmadan çöz. Başlayamadığın sorularla yetiştiremediklerini ayrı işaretle.'
            : reviewPrompt(row);
        candidates.push({date, count: row.wrong + row.blank, priority: repeatedWrong ? 6 : repeatedBlank || row.wrong ? 4 : 3,
          signal: {...base, evidence, advice}});
        continue;
      }
      // A net-only section may show a difference, never a number or cause of mistakes.
      const result = latest.results.find(item => item.section_key === section.key);
      if (!result || result.correct !== null || result.wrong !== null || result.blank !== null || !Number.isFinite(result.net)) continue;
      const prior = comparableExams(group, section.key).find(item => item.id !== latest.id && newest(latest, item) < 0);
      const before = prior?.results.find(item => item.section_key === section.key);
      if (!prior || !before || !Number.isFinite(before.net) || before.net <= result.net) continue;
      const evidence = `2 deneme · ${section.question_count} soru · ${dateLabel(prior.exam_date)} · ${number.format(before.net)} net → ${dateLabel(date)} · ${number.format(result.net)} net.`;
      candidates.push({date, count: 0, priority: 3, signal: {...base, evidence,
        advice: 'Son iki sonucu soru kitapçıklarınla karşılaştır. Düşüşün nedenini ayırt etmek için doğru ve yanlış sayılarını kaydet.'}});
    }
  }
  return candidates;
}

function topicAdvice(topic: Topic) {
  if (topic.mastery === 1) return 'Kaldığın anlatımı tamamla. Ardından ana fikri notlarına bakmadan kendi cümlelerinle açıkla.';
  if (topic.mastery === 2) return 'Çözümlü örneği kapatıp benzer bir soruyu kendi başına çöz. Yardım gereken ilk adımı belirle.';
  if (topic.mastery === 0) return 'Konuya kısa bir girişle başla. İlk örneğin çözümünü kendi cümlelerinle açıkla.';
  return 'Notlarına bakmadan konuyu özetle ve farklı bir örnek çöz. Hatırlayamadığın adımları tekrar listende tut.';
}

function topicCandidates(state: AppState, today: string): Candidate[] {
  const modules = state.education?.profile?.modules;
  const planned = new Set(modules?.tasks === false ? [] : state.tasks.filter(task => task.topic_id &&
    ((taskCompletion(task) < 1 && isRetainedTask(task, today)) || task.plan_date === today)).map(task => task.topic_id));
  const timezone = state.settings?.timezone ?? 'Europe/Istanbul';
  if (modules?.timer !== false) for (const session of state.sessions) {
    if (session.topic_id && (session.status !== 'finished' || session.finished_at && session.accumulated_seconds > 0 &&
      localDate(Date.parse(session.finished_at), timezone) === today)) planned.add(session.topic_id);
  }
  const candidates: Candidate[] = [];
  for (const topic of state.topics) {
    if (planned.has(topic.id) || topic.id.startsWith('__chart_preview__') ||
      topic.exam === 'TYT' && isExcludedTytSubject(topic.subject) ||
      !topic.review_requested && topic.mastery !== 1 && topic.mastery !== 2) continue;
    const updated = Date.parse(topic.updated_at);
    if (!Number.isFinite(updated)) continue;
    const date = localDate(updated, timezone);
    if (date > today) continue;
    const course = state.education?.courses.find(item => item.context === 'yks' && !item.archived &&
      item.exam === topic.exam && item.catalog_subject === topic.subject);
    candidates.push({date, count: 0, priority: topic.review_requested ? 5 : 2, signal: {
      kind: 'topic', key: 'topic:' + topic.id, topicId: topic.id, exam: topic.exam, subject: topic.subject,
      ...(course ? {courseId: course.id} : {}), label: topic.name,
      evidence: [topic.exam, topic.subject, topic.review_requested && 'Tekrar listende', masteryLabels[topic.mastery]].filter(Boolean).join(' · '),
      advice: topicAdvice(topic),
    }});
  }
  return candidates;
}

function courseCandidates(state: AppState, start: string, today: string): Candidate[] {
  const education = state.education, profile = education?.profile;
  const term = education?.terms.find(item => item.id === profile?.active_term_id && !item.archived);
  if (!education || !profile || !term || term.starts_on && term.starts_on > today || term.ends_on && term.ends_on < today) return [];
  const candidates: Candidate[] = [];
  for (const course of education.courses) {
    if (course.archived || course.context !== 'school' || course.term_id !== term.id) continue;
    const base = {key: 'course:' + course.id, kind: 'course' as const, exam: null, courseId: course.id,
      label: course.name, subject: course.name};
    const open = profile.modules.tasks ? state.tasks.filter(task => task.course_id === course.id && task.plan_date <= today &&
      taskCompletion(task) < 1 && isRetainedTask(task, today) && !task.id.startsWith('__chart_preview__')) : [];
    const carried = open.filter(task => task.plan_date < today).length;
    if (open.length) {
      candidates.push({date: today, priority: carried ? 5 : 3, count: open.length, signal: {...base,
        evidence: `${term.name} · ${open.length} açık görev` + (carried ? ` · ${carried} görev önceki günlerden devretti.` : ' · Bugünkü planında'),
        advice: carried ? 'Önce devreden görevde kaldığın adıma dön. Bitirdiğinde görevdeki ilerlemeni güncelle.'
          : 'Planındaki ilk açık görevi gözden geçir. Kalan işi tek oturumda tamamlanabilecek bir adıma indir.',
      }});
      continue;
    }
    if (!profile.modules.results) continue;
    const results = education.results.filter(row => row.course_id === course.id && row.term_id === term.id &&
      recent(row.exam_date, start, today) && Number.isFinite(row.score) && Number.isFinite(row.scale) &&
      row.scale > 0 && row.score >= 0 && row.score <= row.scale).sort(newest);
    const latest = results[0];
    if (!latest || latest.score === latest.scale) continue;
    const prior = results.find(row => newest(latest, row) < 0 && row.assessment_type === latest.assessment_type && row.scale === latest.scale);
    const score = (row: typeof latest) => `${dateLabel(row.exam_date)} · ${number.format(row.score)} / ${number.format(row.scale)}`;
    candidates.push({date: latest.exam_date, priority: prior && latest.score < prior.score ? 4 : 2, count: 0, signal: {...base, schoolResult:true,
      evidence: `${latest.assessment_type} · ${prior ? '2 sonuç · ' + score(prior) + ' → ' : 'Tek sonuç · '}${score(latest)}`,
      advice: 'Değerlendirme ölçütlerini incele. Puan kaybettiğin bölümü belirleyip yanıtını yeniden hazırla.',
    }});
  }
  return candidates;
}

/** Use recorded outcomes and explicit study choices. Priority is for ordering, never a predicted grade. */
export function coachEvidence(state: AppState, today: string): CoachSignal[] {
  const start = addCalendarDays(today, -89);
  if (!state.authenticated || !state.configured || state.education?.needs_onboarding || !start) return [];
  const profile = state.education?.profile;
  const candidates = courseCandidates(state, start, today);
  if (profile?.yks_goal !== false) {
    if (profile?.modules.results !== false) candidates.push(...examCandidates(state, start, today));
    candidates.push(...topicCandidates(state, today));
  }
  candidates.sort((a, b) => b.priority - a.priority || b.date.localeCompare(a.date) || b.count - a.count ||
    a.signal.label.localeCompare(b.signal.label, 'tr') || a.signal.key.localeCompare(b.signal.key));
  const seen = new Set<string>();
  const signals: CoachSignal[] = [];
  for (const {signal} of candidates) {
    const key = signal.kind === 'course' ? signal.key : [signal.kind, signal.exam, subjectKey(signal.subject)].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    signals.push(signal);
    if (signals.length === 8) break;
  }
  return signals;
}
