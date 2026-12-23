'use client';

import {useMemo, useState} from 'react';
import {ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import type {ExamFormatCode, ExamRecord} from '@/lib/domain/types';
import {monthlyExamSeries} from '@/lib/monthly-exam-series';
import {activeBranchSeries, type BranchSeries} from '@/lib/exam-comparison';
import {formatDay} from '@/lib/ui';
import {ExamPlot} from './exam-plot';
import {NetEmpty, NetSummary} from './net-panel';

const formats: {code: ExamFormatCode; label: string}[] = [
  {code: 'TYT', label: 'TYT'},
  {code: 'AYT_SAYISAL', label: 'AYT sayısal'},
  {code: 'BRANCH', label: 'Branş'},
];
const number = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2});

function shiftMonth(month: string, amount: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}

export function MonthlyExamChart({exams, today, branches, onOpen, onAdd}: {
  exams: ExamRecord[]; today: string; branches: BranchSeries[];
  onOpen: (selection: {format: ExamFormatCode; subject: string; start: string; end: string}) => void;
  onAdd?: (format: ExamFormatCode, date: string, branch?: BranchSeries) => void;
}) {
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [format, setFormat] = useState<ExamFormatCode>(() => exams.find(exam => exam.exam_date.startsWith(`${currentMonth}-`))?.format_code ?? 'TYT');
  const [subject, setSubject] = useState('');
  const start = `${month}-01`;
  const end = month === currentMonth ? today : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const monthName = formatDay(start, {month: 'long', year: 'numeric'});
  const branch = format === 'BRANCH' ? activeBranchSeries(branches, subject, start, end) : undefined;
  const candidates = format === 'BRANCH' ? branch?.exams : exams;
  const selectedExams = useMemo(() => (candidates ?? []).filter(exam =>
    exam.format_code === format && exam.exam_date >= start && exam.exam_date <= end),
  [candidates, format, start, end]);
  const points = useMemo(() => monthlyExamSeries(selectedExams, month, format).map(({date, net, count}) => ({
    date, key: date, value: net, count, label: formatDay(date, {day: 'numeric', month: 'short'}),
  })), [selectedExams, month, format]);
  const resultCount = points.reduce((sum, point) => sum + point.count, 0);
  const first = points[0], latest = points.at(-1);
  const change = first && latest && first !== latest ? latest.value - first.value : null;
  const unplottedCount = selectedExams.length - resultCount;
  const averaged = resultCount !== points.length;

  return <section className="net-surface net-panel monthly-exam-chart-card">
    <header className="net-head">
      <h2>Net gelişimi</h2>
      <label className="net-format">
        <span className="sr-only">Deneme türü</span>
        <select value={format} onChange={event => setFormat(event.target.value as ExamFormatCode)}>
          {formats.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
        </select>
        <ChevronDown size={17} aria-hidden="true"/>
      </label>
      <div className="net-month" role="group" aria-label="Grafik ayı">
        <button type="button" aria-label="Önceki ay" onClick={() => setMonth(value => shiftMonth(value, -1))}><ChevronLeft size={19}/></button>
        <strong aria-live="polite">{monthName}</strong>
        <button type="button" aria-label="Sonraki ay" disabled={month >= currentMonth} onClick={() => setMonth(value => shiftMonth(value, 1))}><ChevronRight size={19}/></button>
      </div>
      <button className="net-open" type="button" onClick={() => onOpen({format, subject: branch?.value ?? 'total', start, end})}>
        Tüm analiz <ArrowUpRight size={17} aria-hidden="true"/>
      </button>
    </header>
    {branch && <label className="net-branch">Branş
      <select value={branch.value} onChange={event => setSubject(event.target.value)}>
        {branches.map(group => <option key={group.value} value={group.value}>{group.label}</option>)}
      </select>
    </label>}
    {latest ? <>
      <NetSummary monthly latest={latest.value} average={latest.count > 1} change={change}
        changeLabel={averaged ? 'İlk güne göre' : 'İlk denemeye göre'} count={resultCount}/>
      <ExamPlot key={`${month}-${format}-${branch?.value}`} title={`${monthName} net gelişimi`} points={points} exams={selectedExams}
        grouping="day" sectionLabel={branch?.label ?? formats.find(item => item.code === format)!.label}/>
      <table className="sr-only">
        <caption>{monthName} günlük net sonuçları</caption>
        <thead><tr><th scope="col">Tarih</th><th scope="col">Ortalama net</th><th scope="col">Deneme sayısı</th></tr></thead>
        <tbody>{points.map(point => <tr key={point.date}><td>{point.date}</td><td>{number.format(point.value)}</td><td>{point.count}</td></tr>)}</tbody>
      </table>
      {(averaged || !!unplottedCount) && <p className="net-note">
        {averaged && 'Aynı gündeki denemelerin net ortalaması gösteriliyor. '}
        {!!unplottedCount && `Toplam neti olmayan ${unplottedCount} kayıt çizilmedi.`}
      </p>}
    </> : <NetEmpty
      title={unplottedCount ? 'Bu ay net sonucu yok' : month === currentMonth ? 'Bu ay henüz deneme yok' : 'Bu ay deneme yok'}
      text={unplottedCount ? 'Grafik için deneme kayıtlarına netlerini ekle.' : 'İlk sonucunu ekle, gelişimini burada takip et.'}
      onAdd={onAdd && (() => onAdd(format, end, branch))}/>}
  </section>;
}
