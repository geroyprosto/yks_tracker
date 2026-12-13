'use client';
import { useState } from 'react';
import { ArrowUpRight, NotebookPen, Plus } from 'lucide-react';
import type { AppState } from '@/lib/domain/types';
import { summarizePractice } from '@/lib/practice-summary';
import { localDate, type CommandFn } from '@/lib/ui';
import { Card } from './primitives';
import { Modal } from './modal';
import { PracticeEntryForm } from './practice-entry-form';

function PracticeBar({label,count,total}:{label:string;count:number;total:number}) {
  return <span className="practice-overview-track" role="img" aria-label={label}>
    <span style={{width: (total ? 100 * count / total : 0) + '%'}}/>
  </span>;
}

export function PracticeOverview({ state, preview, command, busy, onOpen }: { state: AppState; preview: boolean; command: CommandFn; busy: boolean; onOpen: () => void }) {
  const [adding, setAdding] = useState(false);
  const today = localDate(Date.parse(state.server_now), state.settings?.timezone ?? 'Europe/Istanbul');
  const summary = summarizePractice(state.practice_entries ?? [], today, 'day');
  const subjects = summary.subjectRows;
  const single = subjects.length === 1 ? subjects[0] : null;
  const metrics = [
    {key:'questionCount',label:'soru',total:summary.totalQuestions},
    {key:'testCount',label:'test',total:summary.totalTests},
  ] as const;
  const writable = state.authenticated && !preview;

  return <><Card className="today-widget practice-overview-card">
    <header className="today-widget-head">
      <h2><NotebookPen aria-hidden="true"/>Soru ve testlerin</h2>
      <button type="button" className="practice-overview-add" disabled={!writable || busy} onClick={() => setAdding(true)}>
        <Plus size={17} aria-hidden="true"/>Kayıt ekle
      </button>
    </header>
    <p className="practice-overview-caption">
      {subjects.length ? 'Bugün' : 'Bugün henüz kayıt yok.'}
      {single && <> · {single.exam && single.exam + ' · '}{single.subject}</>}
      {subjects.length > 1 && ' · ' + summary.entryCount + ' kayıt'}
      {preview && ' · Örnek veri'}
    </p>
    <div className="practice-overview-totals" role="group" aria-label={`Bugün ${summary.totalQuestions} soru ve ${summary.totalTests} test`}>
      {metrics.map(({key,label,total}) => <div key={key} data-metric={key}>
        <strong>{total.toLocaleString('tr-TR')}</strong> {label}
        {single && total > 0 && <PracticeBar label={`${single.subject}: ${total} ${label}`} count={total} total={total}/>}
      </div>)}
    </div>
    {subjects.length > 1 && <ul className="practice-overview-subjects" aria-label="Bugün derslere göre çözümler">
      {subjects.slice(0,3).map(subject => <li key={subject.key}>
        <span>{subject.exam && subject.exam + ' · '}{subject.subject}</span>
        {metrics.map(({key,label,total}) => <div key={key} data-metric={key}>
          <span>{subject[key].toLocaleString('tr-TR')} {label}</span>
          <PracticeBar label={`${subject.subject}: ${subject[key]} ${label}`} count={subject[key]} total={total}/>
        </div>)}
      </li>)}
      {subjects.length > 3 && <li>+{subjects.length - 3} grup daha</li>}
    </ul>}
    <button type="button" className="today-widget-link practice-overview-link" onClick={onOpen}>
      Gün · hafta · ay analizi <ArrowUpRight size={17} aria-hidden="true"/>
    </button>
  </Card>
    {adding && <Modal title="Yeni çözüm kaydı" onClose={() => setAdding(false)}>
      <PracticeEntryForm state={state} entry={null} date={today} today={today} busy={busy} writable={writable} onCancel={() => setAdding(false)} onSave={async payload => {
        if (await command('practice.create', payload)) setAdding(false);
      }}/>
    </Modal>}
  </>;
}
