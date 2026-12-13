import type {AppState, DayMark, DayPlan} from './domain/types';
import {taskCompletion} from './progress';
import {secondsByDay} from './timing';
import {duration, formatDay} from './ui';
import {addCalendarDays} from './yks-countdown';

type Day = {
  date: string;
  partial: boolean;
  seconds: number;
  manualSeconds: number;
  mark: DayMark['kind'] | null;
  targetMinutes: number | null;
  targetSource: 'plan' | 'weekday' | 'daily' | null;
  questions: number;
  tests: number;
  practiceEntries: number;
  exams: number;
  completedTasks: number;
  plannedMinutes: number;
};

const shift = (date: string, offset: number) => addCalendarDays(date, offset)!;
const dateLabel = (date: string) => formatDay(date, {day:'numeric',month:'long',weekday:'long'});
const recorded = (row: {id:string}) => !row.id.startsWith('__chart_preview__');
const hasTime = (d: Day) => d.seconds > 0 || d.mark === 'zero';
const comparable = (d: Day) => !d.partial && d.mark !== 'rest' && hasTime(d);

function summarize(days: Day[]) {
  const sum = (key: 'seconds'|'manualSeconds'|'questions'|'tests'|'practiceEntries'|'exams'|'completedTasks') =>
    days.reduce((total, day) => total + day[key], 0);
  const targeted = days.filter(day => comparable(day) && day.targetMinutes && day.targetMinutes > 0);
  return {
    days, start:days[0].date, end:days[6].date,
    seconds:sum('seconds'), manualSeconds:sum('manualSeconds'),
    questions:sum('questions'), tests:sum('tests'), practiceEntries:sum('practiceEntries'),
    exams:sum('exams'), completedTasks:sum('completedTasks'),
    activeDays:days.filter(d=>d.seconds>0).length,
    missingDays:days.filter(d=>!d.partial && !d.mark && !d.seconds).length,
    restDays:days.filter(d=>d.mark==='rest').length,
    zeroDays:days.filter(d=>d.mark==='zero' && !d.seconds).length,
    targetDays:targeted.length, metDays:targeted.filter(d=>d.seconds >= d.targetMinutes! * 60).length,
  };
}

function nextWeekFeedback(current: ReturnType<typeof summarize>, upcoming: Day[], timer: boolean) {
  const available = upcoming.filter(day => day.mark !== 'rest' && day.targetMinutes !== 0);
  if (!available.length) {
    return {
      feedback:'Önündeki yedi günün hepsi dinlenme günü veya süre hedefi sıfır. Bu planı koruyacaksan dönüşte başlayacağın konuyu şimdiden seçebilirsin.',
      nextStep:'Çalışmaya döndüğünde ilk ele alacağın konuyu seçebilirsin.',
    };
  }
  // Give a concrete adjustment only when the saved plan itself exceeds a known target.
  const over = available.find(day => day.targetMinutes !== null && day.plannedMinutes > day.targetMinutes);
  if (over) {
    const excess = over.plannedMinutes - over.targetMinutes!;
    const other = available.find(day => day.date > over.date && day.targetMinutes !== null &&
      day.targetMinutes - day.plannedMinutes >= excess);
    const warning = dateLabel(over.date) + ' günü için planın süre hedefini ' + duration(excess * 60) + ' aşıyor. ';
    const move = other && 'İşin bir kısmını ' + dateLabel(other.date) + ' gününe ayırabilirsin.';
    return {
      feedback:warning + (move ?? 'O gün için en önemli işi seçip kalanları daha küçük parçalara ayırmayı dene.'),
      nextStep:warning + (move ?? 'Önce en önemli görevi seç.'),
    };
  }
  const first = available[0];
  const label = dateLabel(first.date);
  const active = current.days.filter(d => comparable(d) && d.seconds > 0).sort((a,b) => b.seconds - a.seconds);
  if (active.length < 2) {
    const evidence = current.practiceEntries
      ? 'Soru ve test kayıtların var. '
      : current.completedTasks ? 'Planındaki görevlerden ' + current.completedTasks + ' tanesini tamamladın. ' : '';
    const record = timer ? 'İlk iki çalışmanda net süreyi kaydet.' : 'İlk iki çalışmanın sonunda neyi bitirdiğini kontrol et.';
    return {
      feedback:evidence + label + ' günü tek bir konu seçip nerede duracağını baştan belirle. ' + record,
      nextStep:label + ' günü tek bir konu seç' + (timer ? ' ve çalışırken süre tut.' : '. Bitirince öğrendiklerini özetle.'),
    };
  }
  const peak = active[0];
  const peakShare = peak.seconds / active.reduce((sum,d)=>sum+d.seconds,0);
  const later = available.find(day => day.date >= shift(first.date, 2));
  if (peakShare >= 0.6 && later) {
    const nextStep = 'Sıradaki konuya ' + label + ' günü başlayıp ' + dateLabel(later.date) + ' günü tekrar edebilirsin.';
    return {feedback:'Tam günlerde kaydettiğin sürenin yarısından fazlası ' + dateLabel(peak.date) + ' gününe ait. ' + nextStep, nextStep};
  }
  if (current.targetDays >= 3 && current.metDays * 2 < current.targetDays) {
    const median = Math.floor(active[Math.floor(active.length / 2)].seconds / 60);
    const block = Math.min(30, median, first.targetMinutes ?? Infinity);
    if (block >= 5) {
      const nextStep = label + ' günü ' + block + ' dakikalık bir bölümle başla.';
      return {
        feedback:'Hedefi ve süre kaydı olan ' + current.targetDays + ' tam günün ' + current.metDays +
          ' tanesinde hedefine ulaştın. ' + nextStep + ' Ardından kalan işi yeniden değerlendir.',
        nextStep,
      };
    }
  }
  if (current.exams) {
    return {
      feedback:'Son yedi günde ' + current.exams + ' sınav kaydın var. ' + label +
        ' günü son sınavdaki en zorlayıcı soru tipini seç. Çözümünü kapatıp kendi adımlarınla yeniden dene.',
      nextStep:label + ' günü son sınavda zorlandığın bir soruyu çözümüne bakmadan tekrar çöz.',
    };
  }
  const nextStep = label + ' günü önceki çalışmandan hatırladıklarını yaz.';
  return {
    feedback:active.length + ' tam günde süre kaydın var. ' + nextStep +
      (later ? ' ' + dateLabel(later.date) + ' günü eksik kalan noktaları yeniden kontrol et.'
        : ' Sonra kaynağınla karşılaştırıp eksik kalan noktaları işaretle.'),
    nextStep,
  };
}

/** Calendar days, not 24-hour slices. Never infer study duration from plans, exam results or questions. */
export function coachWeek(state: AppState, today: string, now: number) {
  const profile = state.education?.profile;
  const modules = profile?.modules;
  const yks = profile?.yks_goal !== false;
  const statistics = modules?.statistics !== false;
  const practice = statistics && yks;
  const tasks = modules?.tasks !== false;
  const results = modules?.results !== false;
  const timezone = state.settings?.timezone ?? 'Europe/Istanbul';
  // Avoid splitting years of old timer data. One extra UTC day covers local midnight in any configured zone.
  const cutoff = Date.parse(shift(today, -14) + 'T00:00:00Z');
  const manual = (state.manual_study_entries ?? []).filter(recorded);
  const time = secondsByDay({
    sessions:state.sessions.filter(recorded),
    intervals:state.intervals.filter(i=>recorded(i) && (!i.ended_at || Date.parse(i.ended_at)>cutoff)),
    manual_study_entries:manual,
  }, timezone, now);
  const plans = new Map<string, DayPlan>();
  for (const plan of state.day_plans) {
    if (plan.version > (plans.get(plan.plan_date)?.version ?? -1)) plans.set(plan.plan_date, plan);
  }
  const marks = new Map(state.day_marks.map(m => [m.mark_date, m.kind]));
  const days = Array.from({length:21}, (_, index): Day => {
    const date = shift(today, index - 13);
    const weekday = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const override = plans.get(date);
    const weekly = state.settings?.weekday_targets?.[weekday];
    const targetMinutes = override?.target_minutes ?? weekly ?? state.settings?.daily_target_minutes ?? null;
    return {date, partial:date === today, seconds:time[date] ?? 0, manualSeconds:0, mark:marks.get(date) ?? null,
      targetMinutes, targetSource:override ? 'plan' : weekly != null ? 'weekday' : targetMinutes != null ? 'daily' : null,
      questions:0, tests:0, practiceEntries:0, exams:0, completedTasks:0, plannedMinutes:0};
  });
  const byDate = new Map(days.map(day=>[day.date,day]));
  for (const item of manual) {
    const day = byDate.get(item.study_date);
    if (day) day.manualSeconds += item.duration_seconds;
  }
  if (practice) for (const item of state.practice_entries) {
    const day = byDate.get(item.practice_date);
    if (day && recorded(item)) {
      day.practiceEntries++;
      day.questions += item.question_count;
      day.tests += item.test_count;
    }
  }
  if (results) for (const item of yks ? state.exams : state.education?.results ?? []) {
    const day = byDate.get(item.exam_date);
    if (day && recorded(item) && (yks || ('term_id' in item && item.term_id === profile?.active_term_id))) day.exams++;
  }
  // Expired unfinished tasks disappear. A ratio based on retained rows alone would inflate progress.
  if (tasks) for (const item of state.tasks) {
    const day = byDate.get(item.plan_date);
    if (!day || !recorded(item) || (!yks && (item.exam || item.topic_id))) continue;
    const progress = taskCompletion(item);
    if (progress === 1) day.completedTasks++;
    else if (item.plan_date > today) day.plannedMinutes += Math.ceil(item.planned_minutes * (1 - progress));
  }
  const previous = summarize(days.slice(0,7));
  const current = summarize(days.slice(7,14));
  const matched = current.days.flatMap((day,i) =>
    comparable(day) && comparable(previous.days[i]) ? [day.seconds - previous.days[i].seconds] : []);
  return {
    ...current, previous, previousSeconds:previous.seconds, timezone,
    enabled:{practice, statistics, tasks, results, yks},
    matchedDays:matched.length, matchedDelta:matched.length >= 2 ? matched.reduce((a,b)=>a+b,0) : null,
    ...nextWeekFeedback(current, days.slice(14), modules?.timer !== false),
  };
}

export type CoachWeekData = ReturnType<typeof coachWeek>;
