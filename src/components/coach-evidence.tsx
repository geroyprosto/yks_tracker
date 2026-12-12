'use client';

import {useId, useState} from 'react';
import {ArrowUpRight, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import type {CoachSignal} from '@/lib/coach-evidence';
import styles from './coach-evidence.module.css';

const pageSize = 3;
const kindLabels = {exam: 'Deneme', topic: 'Konu', course: 'Ders'};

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
    <h3>
      <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(!expanded)}>
        Önceliklerin {signals.length > 0 && <span>{signals.length}</span>}
        <ChevronDown size={17} aria-hidden="true"/>
      </button>
    </h3>
    <div id={id} hidden={!expanded}>
      {!signals.length ? <p className={styles.hint}>Şu an öne çıkan bir kayıt yok. Eksik sonuçlar sıfır sayılmaz.</p> : <>
        <p className={styles.hint}>Son 90 günün sınav sonuçları ve güncel çalışma kayıtların değerlendirilir.</p>
        <ol className={styles.list} start={start + 1}>
          {visible.map((signal, index) => <li key={signal.key}>
            <span className={styles.rank} aria-hidden="true">{start + index + 1}</span>
            <div>
              <div className={styles.heading}><h4>{signal.label}</h4><span>{signal.key.startsWith('medicine:')?'Tıp':kindLabels[signal.kind]}</span></div>
              <p className={styles.evidence}>{signal.evidence}</p>
              <p className={styles.advice}>{signal.advice}</p>
              <div className={styles.actions}>
                {canPlan && <button type="button" className={styles.plan} onClick={() => onPlan(signal)}
                  aria-label={signal.label + ' için planla'}><CalendarPlus size={15} aria-hidden="true"/>Planla</button>}
                {signal.examId && <button type="button" onClick={() => onExam(signal.examId!)}
                  aria-label={signal.label + ' denemesini incele'}>Denemeyi incele <ArrowUpRight size={15} aria-hidden="true"/></button>}
                {signal.topicId && <button type="button" onClick={() => onTopic(signal.topicId!)}
                  aria-label={signal.label + ' konusunu aç'}>Konuyu aç <ArrowUpRight size={15} aria-hidden="true"/></button>}
              </div>
            </div>
          </li>)}
        </ol>
        {lastPage > 0 && <div className={styles.pager}>
          <span aria-live="polite" aria-atomic="true">{start + 1}–{start + visible.length} / {signals.length}</span>
          <button type="button" disabled={!current} aria-label="Önceki öncelikler" aria-controls={id}
            onClick={() => setPage(current - 1)}><ChevronLeft size={16} aria-hidden="true"/></button>
          <button type="button" disabled={current === lastPage} aria-label="Sonraki öncelikler" aria-controls={id}
            onClick={() => setPage(current + 1)}><ChevronRight size={16} aria-hidden="true"/></button>
        </div>}
      </>}
    </div>
  </section>;
}
