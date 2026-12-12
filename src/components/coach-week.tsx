'use client';

import {useState} from 'react';
import {ArrowDownRight, ArrowUpRight, BookOpenCheck, CalendarCheck2, ChartNoAxesColumn, ChevronDown,
  ChevronLeft, ChevronRight, CircleDashed, Clock3, Compass, Files, ListChecks, Minus, Moon, NotebookPen} from 'lucide-react';
import type {CoachWeekData} from '@/lib/coach-week';
import {duration, formatDay} from '@/lib/ui';
import styles from './coach-week.module.css';

type Day = CoachWeekData['days'][number];
type Week = CoachWeekData['previous'];
type Props = {report:CoachWeekData; onDay?:(date:string)=>void};
const number = new Intl.NumberFormat('tr-TR');
const time = (seconds:number) => seconds > 0 && seconds < 60 ? '1 dk altı' : duration(seconds);

function period(week: Week) {
  const year = week.start.slice(0,4) !== week.end.slice(0,4) ? 'numeric' : undefined;
  return formatDay(week.start,{day:'numeric',month:'short',year}) + ' – ' + formatDay(week.end,{day:'numeric',month:'short',year});
}

function total(week: Week, questions: boolean) {
  if (questions) return week.practiceEntries ? number.format(week.questions) + ' soru' : '—';
  return week.activeDays || week.zeroDays ? time(week.seconds) : '—';
}

function value(day: Day, questions: boolean) {
  if (questions) return day.practiceEntries ? number.format(day.questions) : '—';
  if (day.seconds || day.mark === 'zero') return time(day.seconds);
  return day.mark === 'rest' ? 'Dinlenme' : '—';
}

function Comparison({report}:{report:CoachWeekData}) {
  const {matchedDelta:delta, matchedDays} = report;
  const Icon = delta === null ? CircleDashed : delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return <div className={styles.trend}>
    <Icon size={18} aria-hidden="true"/>
    <p>{delta === null
      ? 'Süre farkını görmek için iki haftada da aynı günlere ait en az iki tam gün kaydı gerekir.'
      : <>İki haftada da kayıtlı {matchedDays} tam günde toplam süren <strong>{delta === 0
        ? 'aynı' : time(Math.abs(delta)) + (delta > 0 ? ' daha fazla' : ' daha az')}</strong>.</>}</p>
  </div>;
}

function chartScale(peak:number, questions:boolean) {
  if (!peak) return {ceiling:1, ticks:[]};
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(peak / 4)));
  const steps = questions ? [1,2,2.5,5,10].map(n=>n*unit).filter(Number.isInteger)
    : [15,30,60,120,300,600,900,1800,3600,5400,7200,10800,14400,18000,21600];
  const step = steps.find(n=>n*4 >= peak) ?? Math.ceil(peak / 14400) * 3600;
  const count = Math.min(4,Math.max(2,Math.ceil(peak / step)));
  const ticks = Array.from({length:count+1},(_,i)=>{
    const n = i*step;
    const label = questions || !n ? number.format(n) : n < 60 ? n + ' sn'
      : n < 3600 ? number.format(n / 60) + ' dk' : number.format(n / 3600) + ' sa';
    return {height:100*i/count + '%',label};
  });
  return {ceiling:count*step,ticks};
}

function Bar({day,questions,ceiling}:{day:Day; questions:boolean; ceiling:number}) {
  const amount = questions ? day.questions : day.seconds;
  if (amount) return <span className={styles.bar} style={{height:100*amount/ceiling+'%'}}/>;
  const text = value(day,questions);
  return <span className={styles.marker}>{text === 'Dinlenme' ? <Moon size={12}/> : text === '—' ? '–' : '0'}</span>;
}

function WeekChart({report, onDay, questions}: Props & {questions:boolean}) {
  const amount = (day: Day) => questions ? day.questions : day.seconds;
  const target = (day: Day) => !questions && day.mark !== 'rest' ? (day.targetMinutes ?? 0) * 60 : 0;
  const {days,previous} = report;
  const [selected,setSelected] = useState<string|null>(null);
  const recent = days.findLastIndex(day=>value(day,questions) !== '—');
  const index = days.findIndex(day=>day.date === selected);
  const active = index >= 0 ? index : recent >= 0 ? recent : days.length-1;
  const current = days[active];
  const prior = previous.days[active];
  const peak = Math.max(...days.map(amount), ...previous.days.map(amount), ...days.map(target));
  const {ceiling,ticks} = chartScale(peak,questions);
  const navigate = report.enabled.statistics ? onDay : undefined;
  const label = (day:Day)=>{
    const text = value(day,questions);
    return formatDay(day.date) + ', ' + (text === '—' ? 'kayıt yok' : questions ? text + ' soru' : text);
  };
  const goals = days.some(d=>target(d)>0);
  const shift = (offset:number)=>setSelected(days[(active + offset + days.length) % days.length].date);
  return <div className={styles.chart}>
    <div className={styles.totals}>
      {[report,previous].map((week,i)=>{
        const text = total(week,questions);
        return <div key={week.start}>
          <span><i aria-hidden="true"/>{i?'Önceki 7 gün':questions?'Soru sayısı':'Çalışma süresi'}</span>
          <strong>{text === '—' ? <small>Kayıt yok</small> : text}</strong>
          <small>{period(week)}</small>
        </div>;
      })}
    </div>
    <div className={styles.plot} data-empty={!peak}>
      <div className={styles.axis} aria-hidden="true">
        {ticks.map(tick=><span key={tick.label} style={{bottom:tick.height}}><b>{tick.label}</b></span>)}
        {!peak&&<span className={styles.noBars}><ChartNoAxesColumn size={23} aria-hidden="true"/>
          {questions ? 'Çözdüğün sorular' : 'Çalışma süren'} burada görünecek.</span>}
      </div>
      <ol className={styles.days} aria-label={questions?'Günlük soru sayıları':'Günlük çalışma süreleri'}>
        {days.map((day,i)=>{
          const before = previous.days[i];
          const description = [
            label(day), target(day) ? 'Hedef ' + time(target(day)) : '',
            day.partial ? 'Bugün devam ediyor' : '', 'Önceki dönem ' + label(before),
            navigate ? 'Günün çalışma ayrıntılarını aç' : '',
          ].filter(Boolean).join('. ');
          const content = <>
            <span className={styles.bars} aria-hidden="true">
              <Bar day={day} questions={questions} ceiling={ceiling}/>
              <Bar day={before} questions={questions} ceiling={ceiling}/>
              {target(day)>0&&<i style={{bottom:100*target(day)/ceiling+'%'}}/>}
            </span>
            <span className={styles.date}>{formatDay(day.date,{weekday:'short'})}
              <small>{day.partial?'Bugün':formatDay(day.date,{day:'numeric'})}</small>
            </span>
          </>;
          return <li key={day.date} data-active={active===i} data-today={day.partial}
            onPointerEnter={()=>setSelected(day.date)} onFocus={()=>setSelected(day.date)}>
            {navigate?<button type="button" className={styles.day} aria-label={description} title="Günün çalışma ayrıntılarını aç"
              onClick={()=>navigate(day.date)}>{content}</button>:
              <div className={styles.day} role="img" aria-label={description}>{content}</div>}
          </li>;
        })}
      </ol>
    </div>
    <div className={styles.legend}>
      {goals&&<span><i/> Günlük hedef</span>}
      {!questions&&(report.restDays>0||previous.restDays>0)&&<span><Moon size={12} aria-hidden="true"/> Dinlenme</span>}
      <span>– Kayıt yok</span><span>Bugün devam ediyor.</span>
    </div>
    <div className={styles.inspect}>
      <button type="button" onClick={()=>shift(-1)} aria-label="Önceki günü karşılaştır"><ChevronLeft size={17}/></button>
      <div aria-live="polite" aria-atomic="true">
        {[current,prior].map(day=><div key={day.date}>
          <span><i aria-hidden="true"/>{formatDay(day.date,{day:'numeric',month:'short'})}</span>
          <strong>{value(day,questions)==='—'?'Kayıt yok':value(day,questions)}</strong>
        </div>)}
        {goals&&<div><span>Hedef</span><strong>{target(current)?time(target(current)):'—'}</strong></div>}
      </div>
      <button type="button" onClick={()=>shift(1)} aria-label="Sonraki günü karşılaştır"><ChevronRight size={17}/></button>
    </div>
  </div>;
}

function Highlights({report:r}: {report:CoachWeekData}) {
  const previous = r.previous;
  const percent = r.targetDays ? Math.round(100*r.metDays/r.targetDays) : null;
  const rows = [
    {name:'Süre kaydedilen gün',icon:CalendarCheck2,current:r.activeDays,prior:previous.activeDays},
    ...(r.enabled.practice ? [{name:'Soru',icon:NotebookPen,current:r.practiceEntries?r.questions:null,prior:previous.practiceEntries?previous.questions:null},
      {name:'Test',icon:Files,current:r.practiceEntries?r.tests:null,prior:previous.practiceEntries?previous.tests:null}] : []),
    ...(r.enabled.results ? [{name:r.enabled.yks?'Deneme kaydı':'Okul sınavı kaydı',icon:BookOpenCheck,current:r.exams,prior:previous.exams}] : []),
    ...(r.enabled.tasks ? [{name:'Tamamlanmış görev',icon:ListChecks,current:r.completedTasks,prior:previous.completedTasks}] : []),
    {name:'Dinlenme günü',icon:Moon,current:r.restDays,prior:previous.restDays},
    {name:'Süresi bilinmeyen gün',icon:CircleDashed,current:r.missingDays,prior:previous.missingDays},
  ];
  const show = (n:number|null) => n===null?'—':number.format(n);
  return <div className={styles.highlights}>
    <div className={styles.goal}>
      <div className={styles.ring} aria-hidden="true">
        <svg viewBox="0 0 100 100" fill="none" strokeWidth={8}>
          <circle cx={50} cy={50} r={44} stroke="var(--coach-line)"/>
          {!!percent&&<circle cx={50} cy={50} r={44} stroke="var(--coach-accent)" pathLength={100}
            strokeDasharray={percent+' 100'} strokeLinecap="round"/>}
        </svg>
        {percent===null?'—':'%'+percent}
      </div>
      <div>
        <h3>Günlük süre hedefi</h3>
        <p>{r.targetDays
          ? <><strong>{r.metDays} / {r.targetDays} gün</strong> hedefine ulaştın.</>
          : 'Hedefi ve süre kaydı olan tam gün henüz yok.'}</p>
      </div>
    </div>
    <table className={styles.table} aria-label="Yedi günlük dönemlerin karşılaştırması">
      <thead><tr><th scope="col">Kayıtlar</th><th scope="col">Son 7</th><th scope="col">Önceki 7</th></tr></thead>
      <tbody>{rows.map(({name,icon:Icon,current,prior})=><tr key={name}>
        <th scope="row"><span><Icon size={15} aria-hidden="true"/>{name}</span></th>
        <td>{show(current)}</td><td>{show(prior)}</td></tr>)}</tbody>
    </table>
    <Comparison report={r}/>
  </div>;
}

export function CoachWeek({report,onDay}:Props) {
  const [showQuestions,setShowQuestions] = useState(false);
  const questions = report.enabled.practice && showQuestions;
  return <section className={styles.week} aria-label="Haftalık çalışma özeti">
    <div className={styles.layout}>
      <div className={styles.main}>
        <header className={styles.header}>
          <h2>Son 7 gün</h2>
          {report.enabled.practice&&<div className={styles.toggle} role="group" aria-label="Haftalık grafik ölçüsü">
            <button type="button" aria-pressed={!questions} onClick={()=>setShowQuestions(false)}>
              <Clock3 size={15} aria-hidden="true"/>Süre</button>
            <button type="button" aria-pressed={questions} onClick={()=>setShowQuestions(true)}>
              <NotebookPen size={15} aria-hidden="true"/>Soru</button>
          </div>}
        </header>
        <WeekChart report={report} questions={questions} onDay={onDay}/>
      </div>
      <Highlights report={report}/>
    </div>
    <div className={styles.feedback}>
      <span><Compass size={25} strokeWidth={1.6} aria-hidden="true"/></span>
      <div><h3>Önümüzdeki 7 gün</h3><p>{report.feedback}</p></div>
    </div>
    <details className={styles.guide}>
      <summary>Hesaplama ayrıntıları <ChevronDown size={14} aria-hidden="true"/></summary>
      <p>Günler {report.timezone} saatine göre ayrılır. Süre, molalar hariç sayaç aralıklarını ve elle girilen süreleri kapsar.
        {report.manualSeconds>0&&' Son yedi günde elle girilen süre ' + time(report.manualSeconds) + '.'}</p>
      <p>Çalışmadığını işaretlediğin günler sıfır sayılır. Süre kaydı olmayan diğer günler bilinmiyor. Süre farkı için haftanın aynı günlerini eşleştirir, bugünü ve dinlenme günlerini dışarıda bırakırız.</p>
      <p>Günlük hedef için o güne ait son planı, yoksa haftalık ayarlarını kullanırız. Bugün, dinlenme günleri, sıfır hedefli günler ve kayıtsız günler hedef hesabına katılmaz.</p>
      {report.enabled.tasks&&<p>Tamamlanmış görevler plan gününe göre sayılır. Süresi dolan açık görevler silindiği için geçmişe dönük bir tamamlama yüzdesi hesaplanmaz.</p>}
    </details>
  </section>;
}
