'use client';

import {useId, useState} from 'react';
import {ArrowUpRight, BookOpen, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardCheck, GraduationCap, Sprout, Stethoscope} from 'lucide-react';
import type {CoachSignal} from '@/lib/coach-evidence';
import styles from './coach-evidence.module.css';

const pageSize = 3;
const categories = {
  exam: {label: 'Deneme', icon: ClipboardCheck},
  topic: {label: 'Konu', icon: BookOpen},
  course: {label: 'Ders', icon: GraduationCap},
  medicine: {label: 'Tıp', icon: Stethoscope},
};

function SignalHeading({signal}: {signal: CoachSignal}) {
  const category = signal.key.startsWith('medicine:') ? 'medicine' : signal.kind;
  const {label, icon: Icon} = categories[category];
  return <div className={styles.heading} data-category={category}>
    <span className={styles.icon}><Icon size={21} strokeWidth={1.8} aria-hidden="true"/></span>
    <div>
      <span className={styles.category}>{label}</span>
      <h4>{signal.label}</h4>
    </div>
  </div>;
}

export function CoachEvidence({signals, onPlan, onExam, onTopic, canPlan}: {
  signals: CoachSignal[];
  onPlan: (signal: CoachSignal) => void;
  onExam: (id: string) => void;
  onTopic: (id: string) => void;
  canPlan: boolean;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(signals.length / pageSize) - 1);
  const current = Math.min(page, lastPage);
  const start = current * pageSize;
  const visible = signals.slice(start, start + pageSize);
  return <section className={styles.panel} aria-label="Önceliklerin">
    <div className={styles.header}>
      <h3>
        <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={id}
          aria-label={signals.length ? 'Önceliklerin ' + signals.length : 'Önceliklerin'}
          onClick={() => setExpanded(!expanded)}>
          Önceliklerin {!expanded && signals.length > 0 && <span>{signals.length}</span>}
          <ChevronDown size={18} aria-hidden="true"/>
        </button>
      </h3>
      {expanded && lastPage > 0 && <div className={styles.pager}>
        <span aria-live="polite" aria-atomic="true">{start + 1}–{start + visible.length} / {signals.length}</span>
        <button type="button" disabled={!current} aria-label="Önceki öncelikler" aria-controls={id}
          onClick={() => setPage(current - 1)}><ChevronLeft size={17} aria-hidden="true"/></button>
        <button type="button" disabled={current === lastPage} aria-label="Sonraki öncelikler" aria-controls={id}
          onClick={() => setPage(current + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
      </div>}
      {expanded && signals.length > 0 &&
        <p className={styles.hint}>Son 90 günün sınav sonuçları ve güncel çalışma kayıtların değerlendirilir.</p>}
    </div>
    <div id={id} hidden={!expanded}>
      {!signals.length ? <div className={styles.empty}>
        <span className={styles.icon}><Sprout size={22} strokeWidth={1.8} aria-hidden="true"/></span>
        <div>
          <strong>Şu an öne çıkan bir kayıt yok.</strong>
          <p>Yeni çalışma kayıtlarınla bu alan güncellenir. Eksik sonuçlar sıfır sayılmaz.</p>
        </div>
      </div> :
        <ol className={styles.list} start={start + 1} role="list">
          {visible.map(signal => <li key={signal.key}>
            <SignalHeading signal={signal}/>
            <p className={styles.evidence}>{signal.evidence}</p>
            <p className={styles.advice}>{signal.advice}</p>
            <div className={styles.actions}>
              {canPlan && <button type="button" className={styles.plan} onClick={() => onPlan(signal)}
                aria-label={signal.label + ' için planla'}><CalendarPlus size={16} aria-hidden="true"/>Planla</button>}
              {signal.examId && <button type="button" onClick={() => onExam(signal.examId!)}
                aria-label={signal.label + ' denemesini incele'}>Denemeyi incele <ArrowUpRight size={15} aria-hidden="true"/></button>}
              {signal.topicId && <button type="button" onClick={() => onTopic(signal.topicId!)}
                aria-label={signal.label + ' konusunu aç'}>Konuyu aç <ArrowUpRight size={15} aria-hidden="true"/></button>}
            </div>
          </li>)}
        </ol>
      }
    </div>
  </section>;
}
