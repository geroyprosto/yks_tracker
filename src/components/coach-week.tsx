'use client';

import {useState} from 'react';
import {CalendarDays, ChevronDown, ChevronRight, Compass} from 'lucide-react';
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

function comparison(report: CoachWeekData) {
  const delta = report.matchedDelta;
  if (delta === null) return 'Süreleri karşılaştırmak için her iki dönemde de haftanın aynı iki gününde kayıt gerekir.';
  const change = delta === 0 ? 'aynı' : time(Math.abs(delta)) + (delta > 0 ? ' daha fazla' : ' daha az');
  return 'İki dönemde de kaydı olan ' + report.matchedDays + ' tam günde toplam süren ' + change + '.';
}

function WeekChart({report, onDay, questions}: Props & {questions:boolean}) {
  const amount = (day: Day) => questions ? day.questions : day.seconds;
  const target = (day: Day) => !questions && day.mark !== 'rest' ? (day.targetMinutes ?? 0) * 60 : 0;
  const peak = Math.max(1, ...report.days.map(amount), ...report.previous.days.map(amount), ...report.days.map(target));
  const width = (n:number) => 100 * n / peak + '%';
  const navigate = report.enabled.statistics ? onDay : undefined;
  return <div className={styles.chart}>
    <div className={styles.totals}>
      {[report,report.previous].map((week,i)=><div key={week.start}>
        <span><i aria-hidden="true"/>{i?'Önceki 7 gün':'Son 7 gün'}</span>
        <strong>{total(week,questions)}</strong>
        <small>{period(week)}</small>
      </div>)}
    </div>
    <ol className={styles.days} aria-label={questions?'Günlük soru sayıları':'Günlük çalışma süreleri'}>
      {report.days.map((day,index)=>{
        const previous = report.previous.days[index];
        const label = (d:Day) => {
          const text = value(d,questions);
          return formatDay(d.date) + ', ' + (text === '—' ? 'kayıt yok' : questions ? text + ' soru' : text);
        };
        const description = [
          label(day), target(day) ? 'Hedef ' + time(target(day)) : '',
          day.partial ? 'Bugün devam ediyor' : '', 'Önceki dönem ' + label(previous),
          navigate ? 'Günün çalışma ayrıntılarını aç' : '',
        ].filter(Boolean).join('. ');
        const content = <>
          <span className={styles.date}>{day.partial?'Bugün':formatDay(day.date,{weekday:'short'})}
            <small>{formatDay(day.date,{day:'numeric',month:'short'})}</small>
          </span>
          <span className={styles.tracks}>
            <span><i style={{width:width(amount(day))}}/></span>
            <span><i style={{width:width(amount(previous))}}/></span>
            {target(day)>0&&<b style={{left:width(target(day))}}/>}
          </span>
          <span className={styles.values}><strong>{value(day,questions)}</strong><span>{value(previous,questions)}</span></span>
          {navigate&&<ChevronRight size={14} aria-hidden="true"/>}
        </>;
        return <li key={day.date} data-today={day.partial}>
          {navigate?<button type="button" className={styles.row} aria-label={description} title={description}
            onClick={()=>navigate(day.date)}>{content}</button>:
            <div className={styles.row} role="img" aria-label={description} title={description}>{content}</div>}
        </li>;
      })}
    </ol>
    <p className={styles.legend}>
      {!questions&&report.days.some(d=>target(d)>0)&&<span><i aria-hidden="true"/> Günlük hedef</span>}
      <span>— Kayıt yok</span><span>Bugün henüz tamamlanmadı.</span>
    </p>
  </div>;
}

function Highlights({report:r}: {report:CoachWeekData}) {
  const previous = r.previous;
  const rows = [
    {name:'Süre kaydedilen gün', current:r.activeDays, prior:previous.activeDays},
    ...(r.enabled.practice ? [{name:'Soru',current:r.practiceEntries?r.questions:null,prior:previous.practiceEntries?previous.questions:null},
      {name:'Test',current:r.practiceEntries?r.tests:null,prior:previous.practiceEntries?previous.tests:null}] : []),
    ...(r.enabled.results ? [{name:r.enabled.yks?'Deneme kaydı':'Okul sınavı kaydı',current:r.exams,prior:previous.exams}] : []),
    ...(r.enabled.tasks ? [{name:'Tamamlanmış görev',current:r.completedTasks,prior:previous.completedTasks}] : []),
    {name:'Dinlenme günü',current:r.restDays,prior:previous.restDays},
    {name:'Süresi bilinmeyen gün',current:r.missingDays,prior:previous.missingDays},
  ];
  const show = (n:number|null) => n===null?'—':number.format(n);
  return <div className={styles.highlights}>
    <h3>Günlük süre hedefi</h3>
    <p className={styles.goal}>{r.targetDays
      ? <><strong>{r.metDays} / {r.targetDays} gün</strong> hedefine ulaştın.</>
      : 'Hedefi ve süre kaydı olan tam gün henüz yok.'}</p>
    <p className={styles.explanation}>Bugün, dinlenme günleri ve kayıtsız günler hedef hesabına katılmaz.</p>
    <table className={styles.table} aria-label="Yedi günlük dönemlerin karşılaştırması">
      <thead><tr><th scope="col">Kayıtlar</th><th scope="col">Son 7</th><th scope="col">Önceki 7</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.name}><th scope="row">{row.name}</th>
        <td>{show(row.current)}</td><td>{show(row.prior)}</td></tr>)}</tbody>
    </table>
    <p className={styles.explanation}>{comparison(r)}</p>
  </div>;
}

export function CoachWeek({report,onDay}:Props) {
  const [showQuestions,setShowQuestions] = useState(false);
  const questions = report.enabled.practice && showQuestions;
  return <section className={styles.week} aria-label="Haftalık çalışma özeti">
    <header className={styles.header}>
      <h2><CalendarDays size={18} aria-hidden="true"/>Son 7 gün</h2>
      {report.enabled.practice&&<div className={styles.toggle} role="group" aria-label="Haftalık grafik ölçüsü">
        <button type="button" aria-pressed={!questions} onClick={()=>setShowQuestions(false)}>Süre</button>
        <button type="button" aria-pressed={questions} onClick={()=>setShowQuestions(true)}>Soru</button>
      </div>}
    </header>
    <div className={styles.layout}>
      <WeekChart report={report} questions={questions} onDay={onDay}/>
      <Highlights report={report}/>
    </div>
    <div className={styles.feedback}>
      <Compass size={19} aria-hidden="true"/>
      <div><h3>Önümüzdeki 7 gün</h3><p>{report.feedback}</p></div>
    </div>
    <details className={styles.guide}>
      <summary>Hesaplama ayrıntıları <ChevronDown size={14} aria-hidden="true"/></summary>
      <p>Günler {report.timezone} saatine göre ayrılır. Süre, molalar hariç sayaç aralıklarını ve elle girilen süreleri kapsar.
        {report.manualSeconds>0&&' Son yedi günde elle girilen süre ' + time(report.manualSeconds) + '.'}</p>
      <p>Çalışmadığını işaretlediğin günler sıfır sayılır. Süre kaydı olmayan diğer günler bilinmiyor. Süre farkı için haftanın aynı günlerini eşleştirir, bugünü ve dinlenme günlerini dışarıda bırakırız.</p>
      <p>Günlük hedef için o güne ait son planı, yoksa haftalık ayarlarını kullanırız. Sıfır hedefli günlerde hedef değerlendirmesi yapılmaz.</p>
      {report.enabled.tasks&&<p>Tamamlanmış görevler plan gününe göre sayılır. Süresi dolan açık görevler silindiği için geçmişe dönük bir tamamlama yüzdesi hesaplanmaz.</p>}
    </details>
  </section>;
}
