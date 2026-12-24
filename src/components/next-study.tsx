'use client';

import {useRef, useState} from 'react';
import {ArrowRight, ChevronDown, ListStart, Play} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {compareTaskPriority, nextStudyOptions, studyTimeChoices, studyTimerPayload, type StudySuggestion} from '@/lib/next-study';
import {duration, formatDay, type CommandFn} from '@/lib/ui';
import {isReviewStep, planTitleType, taskOrder} from '@/lib/daily-tasks';
import styles from './next-study.module.css';

type Props = {
  state: AppState;
  today: string;
  remainingSeconds: number | null;
  command: CommandFn;
  busy: boolean;
  openTimer: () => void;
};

const priorities = {high:'Yüksek öncelik', normal:'Normal öncelik', low:'Düşük öncelik'};

function goalLabel(seconds: number | null) {
  if (seconds === null) return null;
  if (!seconds) return 'Süre hedefine ulaştın';
  if (seconds < 60) return 'Hedefe 1 dakikadan az kaldı';
  return 'Hedefe ' + duration(Math.ceil(seconds / 60) * 60) + ' kaldı';
}

export function useStudyTimer({command, busy, openTimer}: Pick<Props, 'command' | 'busy' | 'openTimer'>) {
  const [error, setError] = useState('');
  const starting = useRef(false);
  const start = async (suggestion: StudySuggestion) => {
    if (busy || starting.current) return;
    if (!navigator.onLine) {
      setError('Sayacı başlatmak için internete bağlan.');
      return;
    }
    starting.current = true;
    setError('');
    try {
      if (await command('timer.start', studyTimerPayload(suggestion))) openTimer();
      else setError('Sayaç başlatılamadı. Bağlantını kontrol edip yeniden dene.');
    } finally { starting.current = false; }
  };
  return {start, error, clearError: () => setError('')};
}

export function NextStudy({state, today, remainingSeconds, command, busy, openTimer}: Props) {
  const [selection, setSelection] = useState<string | null>(null);
  const [available, setAvailable] = useState<number | null>(null);
  const {start, error, clearError} = useStudyTimer({command, busy, openTimer});
  const {choices, preferred} = studyTimeChoices(remainingSeconds);
  const options = nextStudyOptions(state, today, available ?? preferred).filter(option => !isReviewStep(option.task));
  if (!options.length) return null;
  // Within each priority, follow the saved plan until the student selects a time budget.
  if (available === null && options.every(item => planTitleType(item.task.title))) {
    options.sort((a,b) => compareTaskPriority(a.task,b.task) || Number(!a.expires) - Number(!b.expires) || taskOrder(a.task,b.task));
  }

  const index = Math.max(0, options.findIndex(item => item.task.id === selection));
  const suggestion = options[index];
  const {task, estimate, expires, nextStep} = suggestion;
  const budget = available ?? (estimate && estimate > preferred ? Math.min(estimate, 360) : preferred);
  const minutes = Math.min(estimate ?? budget, budget);
  const times = [...new Set([...choices, 90, 120, budget])].sort((a,b) => a-b);
  const course = [task.exam, task.subject].filter(Boolean).join(' ');
  return <details className={styles.panel}>
    <summary className={styles.summary}>
      <ListStart size={19} aria-hidden="true"/>
      <span className={styles.title} aria-live="polite" aria-atomic="true">
        <span>{index ? 'Seçtiğin görev' : 'Sıradaki öneri'} · {minutes} dk</span>
        <strong>{task.title}</strong>
      </span>
      <ChevronDown className={styles.arrow} size={18} aria-hidden="true"/>
    </summary>
    <div className={styles.body}>
      <div>
        <p>{[course, task.study_type, priorities[task.priority]].filter(Boolean).join(' · ')}</p>
        {expires && <p className={styles.deadline}>Önceki plandan kaldı. {formatDay(expires, {day:'numeric', month:'long'})} tarihinde silinir.</p>}
        {nextStep && <p className={styles.step}>İlk açık adım · <strong>{nextStep}</strong></p>}
      </div>
      <div>
        <p className={styles.timeLabel}><strong>Ayırabileceğin süre</strong><span>{goalLabel(remainingSeconds)}</span></p>
        <div className={styles.choices} role="group" aria-label="Ayırabileceğin süre">
          {times.map(value => <button key={value} type="button" aria-pressed={budget === value}
            onClick={() => {setAvailable(value); setSelection(null); clearError();}}>{value} dk</button>)}
        </div>
      </div>
      <p>{estimate === null ? task.planned_minutes ? 'Planladığın süre doldu. Görev hâlâ açık.' : 'Bu göreve süre belirlemedin.'
        : 'Tahmini kalan süre ' + estimate + ' dk.'} Sayaç bittiğinde görevi kendin tamamlarsın.</p>
      <div className={styles.actions}>
        {options.length > 1 && <button type="button" className={styles.other}
          onClick={() => {setSelection(options[(index + 1) % options.length].task.id); clearError();}}>
          Başka görev <span>{index + 1}/{options.length}</span><ArrowRight size={15} aria-hidden="true"/>
        </button>}
        <button className="button primary" type="button" disabled={busy} onClick={() => void start({...suggestion, minutes})}
          aria-label={minutes + ' dk çalış · ' + task.title + ' için ' + minutes + ' dakikalık sayacı başlat'}>
          <Play size={15} aria-hidden="true"/>{minutes} dk çalış
        </button>
      </div>
      {error && <p role="alert" className="error-text">{error}</p>}
    </div>
  </details>;
}
