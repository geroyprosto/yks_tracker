'use client';

import {useRef, useState} from 'react';
import {
  ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronDown, Clock3, Info, Moon, MoveRight, ShieldCheck,
} from 'lucide-react';
import {balanceMovePayload, type BalanceDay, type BalanceSuggestion} from '@/lib/coach-balance';
import type {CoachPlan} from '@/lib/coach-plan';
import type {AppState} from '@/lib/domain/types';
import {planDuration} from '@/lib/task-week';
import {formatDay, type CommandFn} from '@/lib/ui';
import {Modal} from './modal';
import styles from './coach-balance.module.css';

type Props = {
  state: AppState; today: string; plan: Pick<CoachPlan,'balance'|'remainingMinutes'|'left'>;
  command: CommandFn; busy: boolean; onTask: (id:string) => void;
};
const shortDate = (date:string) => formatDay(date,{day:'numeric',month:'short'});
const priorities = {high:'Yüksek öncelik',normal:'Normal öncelik',low:'Düşük öncelik'};

// Keep the original title in the preview and when the time in it differs from the remaining work.
function rowTitle(title:string, minutes:number) {
  const suffix = title.match(/\s*[·•]\s*(\d+)\s*dk\.?\s*$/i);
  return minutes && suffix && Number(suffix[1]) === minutes
    ? title.slice(0,suffix.index).trim() || title : title;
}

function dayStatus(day:BalanceDay) {
  if (day.rest) return 'Dinlenme günü';
  if (day.capacity === null) return 'Süre hedefi yok';
  const free = day.capacity - day.minutes;
  if (free < 0) return planDuration(-free) + ' fazla';
  if (day.unknown) return day.unknown + ' görevin süresi belirsiz';
  return free ? planDuration(free) + ' boşluk' : 'Süre hedefi dolu';
}

const overTarget = (day:BalanceDay) => day.capacity !== null && day.minutes > day.capacity;

function DayBar({day,max,targetsOnly}: {day:BalanceDay; max:number; targetsOnly:boolean}) {
  const capacity = day.capacity ?? 0;
  const height = (minutes:number) => 100 * minutes / max + '%';
  const label = targetsOnly ? day.capacity : day.unknown && !day.minutes ? null : day.minutes;
  return <>
    <span className={styles.plot} aria-hidden="true">
      {capacity > 0 && <span className={styles.target} style={{height:height(capacity)}}/>}
      {day.minutes > 0 && <span className={styles.load} style={{height:height(day.minutes)}}>
        {overTarget(day) && <span style={{height:100 * (day.minutes - capacity) / day.minutes + '%'}}/>}
      </span>}
      {capacity > 0 && <span className={styles.mark} style={{bottom:height(capacity)}}/>}
      {!capacity && !day.minutes && (day.rest ? <Moon size={17}/> : <span className={styles.base}/>)}
    </span>
    <span className={styles.value}>
      {day.rest && !day.minutes ? '–' : label ?? '–'}
      {!targetsOnly && day.unknown > 0 && day.minutes > 0 && '+'}
    </span>
  </>;
}

function SelectedDay({day,today,limited,onTask}: {day:BalanceDay; today:string; limited:boolean; onTask:Props['onTask']}) {
  const isToday = day.date === today;
  const customTime = isToday && limited;
  const goalLabel = customTime ? 'Planında kalan' : isToday ? 'Hedefe kalan' : 'Hedef';
  const goal = day.capacity !== null && !day.rest
    ? <span>{goalLabel} <b>{planDuration(day.capacity)}</b></span> : null;
  const empty = isToday && !day.rest && day.target && day.capacity !== null && day.target > day.capacity
    ? (day.capacity || customTime ? 'Günlük hedefin ' + planDuration(day.target) : 'Süre hedefine ulaştın') + ' · Açık görev yok'
    : 'Bu tarihte açık görevin yok.';
  const overview = <>
    <span className={styles.dayInfo}>
      <time dateTime={day.date}>{isToday && <strong>Bugün </strong>}{formatDay(day.date)}</time>
      <span className={styles.metrics}>
        {!day.count ? empty : <>
          {day.minutes > 0 && <span>{day.unknown > 0 && 'En az '}<b>{planDuration(day.minutes)}</b> planlandı</span>}
          {goal}
          {day.unknown > 0 && (!goal || overTarget(day)) && <span>{day.unknown} görevin süresi belirsiz</span>}
        </>}
      </span>
    </span>
    <span className={styles.status}>
      {day.rest ? <Moon size={15} aria-hidden="true"/> : <Clock3 size={15} aria-hidden="true"/>}
      {!day.count && goal ? goal : dayStatus(day)}
    </span>
  </>;
  return <div className={styles.day} aria-live="polite" data-over={overTarget(day)}>
    {day.count > 0 ? <details key={day.date}>
      <summary className={styles.dayHeading}>
        {overview}
        <span className={styles.toggle}>{day.count} açık görev <ChevronDown size={16} aria-hidden="true"/></span>
      </summary>
      {day.items.map(({task,minutes}) => <button key={task.id} type="button" className={styles.link} onClick={() => onTask(task.id)}>
        <span>{rowTitle(task.title,minutes)}</span>
        <small>
          {minutes > 0 && <span className={styles.share} aria-hidden="true">
            <span style={{width:100 * minutes / day.minutes + '%'}}/>
          </span>}
          {minutes ? planDuration(minutes) : 'Süre belirsiz'}
        </small>
        <ArrowUpRight size={16} aria-hidden="true"/>
      </button>)}
    </details> : <div className={styles.dayHeading}>{overview}</div>}
  </div>;
}

function MoveRow({item,onTask,onReview,disabled}: {
  item:BalanceSuggestion; onTask:Props['onTask']; onReview:()=>void; disabled:boolean;
}) {
  const {task,minutes,source,date} = item;
  const title = rowTitle(task.title,minutes);
  return <article className={styles.move}>
    <div>
      <button type="button" className={styles.link} onClick={() => onTask(task.id)}>
        <span>{title}</span><ArrowUpRight size={16} aria-hidden="true"/>
      </button>
      {task.priority !== 'normal' && <small>{priorities[task.priority]}</small>}
      {source.date === date && <p>{item.reason}</p>}
      {source.rest && <p>{shortDate(source.date)} dinlenme günün.</p>}
    </div>
    <span className={styles.duration}>{planDuration(minutes)}</span>
    <div className={styles.dates}>
      <time dateTime={task.plan_date}>{shortDate(task.plan_date)}</time>
      <MoveRight size={20} aria-label="yerine"/>
      <time dateTime={date}>{shortDate(date)}</time>
    </div>
    <button type="button" className={styles.inspect} disabled={disabled}
      aria-label={'Taşımayı incele, ' + title} onClick={onReview}>İncele <ArrowRight size={16} aria-hidden="true"/></button>
  </article>;
}

function MovePreview({item}: {item: BalanceSuggestion}) {
  const {task, source, destination, minutes} = item;
  const max = Math.max(source.minutes,destination.minutes + minutes);
  return <div className={styles.preview}>
    <div>
      <strong>{task.title}</strong>
      <p>{priorities[task.priority]}{rowTitle(task.title,minutes) === task.title && ' · ' + planDuration(minutes)}</p>
    </div>
    <div className={styles.route}>
      <time dateTime={task.plan_date}>{formatDay(task.plan_date)}</time>
      <ArrowRight size={19} aria-label="yerine"/>
      <time dateTime={destination.date}>{formatDay(destination.date)}</time>
    </div>
    <p>{item.reason}</p>
    {source.date !== destination.date && source.date !== task.plan_date &&
      <p>Önceki günden kalan bu görev bugünün toplamına dahil.</p>}
    {source.date === destination.date
      ? <p>Bu görev zaten bugünün yüküne dahil. Tarihi güncellenirken toplam süre değişmez.</p>
      : <div className={styles.changes}>
        {[source,destination].map(day => {
          const after = day.minutes + (day === source ? -minutes : minutes);
          return <div key={day.date}>
            <div className={styles.changeLabel}>
              <span>{shortDate(day.date)}</span>
              <strong>{planDuration(day.minutes)} → {planDuration(after)}</strong>
            </div>
            <div className={styles.track} aria-hidden="true">
              <span style={{width:100 * day.minutes / max + '%'}}/>
              <span style={{width:100 * after / max + '%'}}/>
            </div>
          </div>;
        })}
      </div>}
    <p className={styles.preserve}><ShieldCheck size={19} aria-hidden="true"/>
      Görev yeni günün sonuna eklenir. Önceliğin, tamamladığın adımlar ve çalışma kayıtların korunur.</p>
  </div>;
}

export function CoachBalance({state,today,plan,command,busy,onTask}:Props) {
  const [date,setDate] = useState(today);
  const [review,setReview] = useState<BalanceSuggestion | null>(null);
  const [expanded,setExpanded] = useState(false);
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const submitting = useRef(false);
  const dates = useRef<Array<HTMLButtonElement | null>>([]);
  const {balance:{days,suggestions},remainingMinutes} = plan;
  const limited = remainingMinutes !== plan.left;
  if (!days.length) return null;
  const selected = days.find(day => day.date === date) ?? days[0];
  const max = Math.max(...days.map(day => Math.max(day.minutes,day.capacity ?? 0)));
  const hasTarget = days.some(day => day.capacity !== null && day.capacity > 0);
  const overflow = days.some(overTarget);
  const count = days.reduce((sum,day) => sum + day.count,0);
  const stale = review && !suggestions.some(item => item.reviewKey === review.reviewKey);
  const close = () => {if (!submitting.current) {setReview(null); setError('');}};
  const confirm = async () => {
    if (!review || busy || submitting.current) return;
    const payload = balanceMovePayload(state,today,remainingMinutes,review.reviewKey);
    if (!payload) {setError('Plan değişti. Güncel öneriyi yeniden incele.'); return;}
    setError('');
    submitting.current = true;
    setSending(true);
    try {
      if (await command('task.update',payload)) {
        setDate(review.date);
        setReview(null);
      } else setError('Görev taşınamadı. Bağlantını ve güncel planını kontrol et.');
    } catch { setError('Görev taşınamadı. Güncel planını kontrol et.'); }
    finally { submitting.current = false; setSending(false); }
  };

  return <section className={styles.balance} aria-label="7 günlük görev dengesi">
    <header className={styles.heading}>
      <div>
        <h2>7 günlük görev dengesi</h2>
        <p><CalendarDays size={15} aria-hidden="true"/>{shortDate(today)} – {shortDate(days[6].date)}
          {count > 0 && ' · ' + count + ' açık görev'}
        </p>
      </div>
      {max > 0 && <div className={styles.legend}>
        {count > 0 && <span className={styles.plannedKey}>Görev süresi (dk)</span>}
        {hasTarget && <span className={styles.targetKey}>Süre hedefi{!count && ' (dk)'}</span>}
        {overflow && <span className={styles.overKey}>Hedef aşımı</span>}
      </div>}
    </header>
    <div role="group" aria-label="Günlük görev yükü" className={styles.week}>
      {days.map((day,index) => <button type="button" key={day.date} onClick={() => setDate(day.date)}
        ref={button => {dates.current[index] = button;}}
        onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 :
            event.key === 'Home' ? 0 : event.key === 'End' ? days.length - 1 : null;
          if (next === null) return;
          event.preventDefault();
          const target = (next + days.length) % days.length;
          setDate(days[target].date);
          dates.current[target]?.focus();
        }}
        aria-label={[formatDay(day.date),day.count + ' açık görev',planDuration(day.minutes),dayStatus(day)].join(' · ')}
        aria-current={day.date === today ? 'date' : undefined} aria-pressed={selected === day}
        data-over={overTarget(day)}>
        <span className={styles.weekday}>{formatDay(day.date,{weekday:'short'})}</span>
        <strong>{Number(day.date.slice(-2))}</strong>
        {max > 0 ? <DayBar day={day} max={max} targetsOnly={!count}/> :
          day.rest && <Moon size={15} aria-hidden="true"/>}
      </button>)}
    </div>
    <SelectedDay day={selected} today={today} limited={limited} onTask={onTask}/>
    {suggestions.length ? <div className={styles.suggestions}>
      <h3>Taşıma önerileri <span>{suggestions.length}</span></h3>
      {suggestions.slice(0,expanded ? suggestions.length : 3).map(item =>
        <MoveRow key={item.task.id} item={item} onTask={onTask} disabled={busy || sending}
          onReview={() => {setReview(item); setError('');}}/>)}
      {suggestions.length > 3 && <button type="button" className={styles.more} aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Daha az göster' : 'Tüm önerileri gör (' + suggestions.length + ')'}
        <ChevronDown size={16} aria-hidden="true"/></button>}
    </div> : count > 0 && <p className={styles.empty}>
      {overflow ? <Info size={17} aria-hidden="true"/> : <Check size={17} aria-hidden="true"/>}
      {overflow
        ? 'Yoğun günler için uygun bir taşıma bulamadım. Günlerin görevlerini açıp süreleri kontrol edebilirsin.'
        : 'Şu an taşıma önerisi yok.'}
    </p>}
    {count > 0 && <details className={styles.note}>
      <summary><Info size={16} aria-hidden="true"/>Süreler nasıl hesaplanıyor? <ChevronDown size={15} aria-hidden="true"/></summary>
      <p>Süreler açık adımlara ve görevle bağlantılı sayaçlara göre tahmin edilir. {limited ? 'Bugün için planına ayırdığın süre kullanılır.' : 'Bugün için sadece hedefe kalan süre kullanılır.'}</p>
    </details>}
    {review && <Modal title="Görevi başka güne taşı" onClose={close}>
      <MovePreview item={review}/>
      {(stale || error) && !sending && <p className="error-text" role="alert">
        {stale ? 'Plan değişti. Pencereyi kapatıp güncel öneriyi incele.' : error}
      </p>}
      <div className={styles.actions}>
        <button type="button" data-initial-focus className="button secondary" disabled={sending} onClick={close}>Vazgeç</button>
        <button type="button" className="button primary" disabled={busy || sending || Boolean(stale)}
          onClick={() => void confirm()}>{sending ? 'Taşınıyor…' : 'Taşımayı onayla'}</button>
      </div>
    </Modal>}
  </section>;
}
