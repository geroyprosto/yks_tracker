'use client';

import {useId, useState} from 'react';
import {ArrowUpRight, Atom, BookOpen, BookOpenText, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardCheck, Dna, FlaskConical, Globe2, GraduationCap, Landmark, Sprout, SquareRadical, Stethoscope} from 'lucide-react';
import type {CoachSignal} from '@/lib/coach-evidence';
import styles from './coach-evidence.module.css';

const pageSize = 3;
const subjectIcons: Record<string,typeof BookOpen> = {
  Matematik: SquareRadical, Türkçe: BookOpenText, Fizik: Atom, Kimya: FlaskConical,
  Biyoloji: Dna, Coğrafya: Globe2, Tarih: Landmark,
};

function SignalHeading({signal}: {signal:CoachSignal}){
  const medicine=signal.key.startsWith('medicine:');
  const fallback=signal.kind==='exam'?ClipboardCheck:signal.kind==='course'?GraduationCap:BookOpen;
  const Icon=medicine?Stethoscope:Object.hasOwn(subjectIcons,signal.subject)?subjectIcons[signal.subject]:fallback;
  return <>
    <span className={styles.icon}><Icon size={23} strokeWidth={1.9} aria-hidden="true"/></span>
    <span className={styles.label}>{signal.label}</span>
    <ChevronDown size={17} aria-hidden="true"/>
  </>;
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
  const [selected, setSelected] = useState<string|null>(null);
  const changePage = (index:number) => {
    setPage(index);
    setSelected(null);
  };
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
          onClick={() => changePage(current - 1)}><ChevronLeft size={17} aria-hidden="true"/></button>
        <button type="button" disabled={current === lastPage} aria-label="Sonraki öncelikler" aria-controls={id}
          onClick={() => changePage(current + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
      </div>}
    </div>
    <div id={id} hidden={!expanded}>
      {!signals.length ? <div className={styles.empty}>
        <Sprout size={22} aria-hidden="true"/>Çalıştıkça önerilerin burada görünecek.
      </div> :
        <ol className={styles.list} start={start+1} role="list">
          {visible.map((signal,index)=>{
            const open=selected===signal.key;
            const details=id+'-details-'+index;
            return <li key={signal.key}>
              <div className={styles.tile} data-open={open}>
                <button type="button" className={styles.choice} aria-expanded={open} aria-controls={details}
                  aria-label={signal.label+' ayrıntıları'} onClick={()=>setSelected(open?null:signal.key)}>
                  <SignalHeading signal={signal}/>
                </button>
                {canPlan&&<button type="button" className={styles.plan} onClick={()=>onPlan(signal)}
                  aria-label={signal.label+' için planla'} title={signal.label+' için planla'}>
                  <CalendarPlus size={20} aria-hidden="true"/>
                </button>}
              </div>
              <div id={details} className={styles.details} hidden={!open}>
                <div>
                  <p>{signal.advice}</p>
                  <p className={styles.evidence}>{signal.evidence}</p>
                </div>
                {signal.examId&&<button type="button" onClick={()=>onExam(signal.examId!)}
                  aria-label={signal.label+' denemesini incele'}>Denemeyi incele <ArrowUpRight size={17} aria-hidden="true"/></button>}
                {signal.topicId&&<button type="button" onClick={()=>onTopic(signal.topicId!)}
                  aria-label={signal.label+' konusunu aç'}>Konuyu aç <ArrowUpRight size={17} aria-hidden="true"/></button>}
              </div>
            </li>;
          })}
        </ol>}
    </div>
  </section>;
}
