'use client';

import {useRef, useState} from 'react';
import {ArrowRight, ArrowUpRight, Moon} from 'lucide-react';
import {balanceMovePayload, coachBalance, type BalanceDay, type BalanceSuggestion} from '@/lib/coach-balance';
import type {AppState} from '@/lib/domain/types';
import {planDuration} from '@/lib/task-week';
import {formatDay, type CommandFn} from '@/lib/ui';
import {Modal} from './modal';
import styles from './coach-balance.module.css';

type Props = {
  state: AppState; today: string; remainingMinutes: number | null;
  command: CommandFn; busy: boolean; onTask: (id:string) => void;
};
const shortDate = (date:string) => formatDay(date,{day:'numeric',month:'short'});
const priorities = {high:'Yüksek öncelik',normal:'Normal öncelik',low:'Düşük öncelik'};

function dayStatus(day:BalanceDay) {
  if (day.rest) return 'Dinlenme günü';
  if (day.capacity === null) return 'Süre hedefi yok';
  const free = day.capacity - day.minutes;
  if (free < 0) return planDuration(-free) + ' fazla';
  if (day.unknown) return 'Süresi belirsiz görev var';
  return free ? planDuration(free) + ' boşluk' : 'Süre hedefi dolu';
}

function MovePreview({item}: {item: BalanceSuggestion}) {
  const {task, source, destination, minutes} = item;
  return <div className={styles.preview}>
    <strong>{task.title}</strong>
    <p>{formatDay(task.plan_date)} → {formatDay(destination.date)}</p>
    <p>{item.reason}</p>
    {source.date !== destination.date && source.date !== task.plan_date &&
      <p>Önceki günden kalan bu görev bugünün toplamına dahil.</p>}
    {source.date === destination.date
      ? <p>Bu görev zaten bugünün yüküne dahil. Tarihi güncellenirken toplam süre değişmez.</p>
      : <div className={styles.changes}>
        {[source,destination].map(day => <div key={day.date}>
          <span>{shortDate(day.date)}</span>
          <strong>{planDuration(day.minutes)} → {planDuration(day.minutes + (day === source ? -minutes : minutes))}</strong>
        </div>)}
      </div>}
    <p>Görev yeni günün sonuna eklenir. Önceliğin, tamamladığın adımlar ve çalışma kayıtların korunur.</p>
  </div>;
}

export function CoachBalance({state,today,remainingMinutes,command,busy,onTask}:Props) {
  const [date,setDate] = useState(today);
  const [review,setReview] = useState<BalanceSuggestion | null>(null);
  const [expanded,setExpanded] = useState(false);
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const submitting = useRef(false);
  const {days,suggestions} = coachBalance(state,today,remainingMinutes);
  if (!days.length) return null;
  const selected = days.find(day => day.date === date) ?? days[0];
  const max = Math.max(1,...days.map(day => Math.max(day.minutes,day.capacity ?? 0)));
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

  return <section className={'card ' + styles.balance} aria-label="7 günlük görev dengesi">
    <header className={styles.line}>
      <h2>7 günlük görev dengesi</h2>
      <span>{shortDate(today)} – {shortDate(days[6].date)}</span>
    </header>
    {!count ? <p>Önümüzdeki yedi güne ait açık görevin yok.</p> : <>
      <div className={styles.legend}>
        <span>Tahmini görev süresi (dk)</span><span>Günlük süre hedefi</span>
      </div>
      <div className={styles.week} role="group" aria-label="Günlük görev yükü">
        {days.map(day => <button type="button" key={day.date} onClick={() => setDate(day.date)}
          aria-label={[formatDay(day.date),day.count + ' açık görev',planDuration(day.minutes),dayStatus(day)].join(' · ')}
          aria-current={day.date === today ? 'date' : undefined} aria-pressed={selected === day}
          data-over={day.capacity !== null && day.minutes > day.capacity}>
          <span>{day.unknown && !day.minutes ? '–' : day.minutes}</span>
          <span className={styles.bar} aria-hidden="true">
            {day.minutes > 0 && <i style={{height:(100 * day.minutes / max) + '%'}}/>}
            {day.capacity !== null && !day.rest && <b style={{bottom:(100 * day.capacity / max) + '%'}}/>}
            {day.rest && <Moon size={14}/>}
          </span>
          <span>{formatDay(day.date,{weekday:'short'})}</span>
          <strong>{Number(day.date.slice(-2))}</strong>
        </button>)}
      </div>
      <div className={styles.day} aria-live="polite">
        <div className={styles.line}>
          <strong>{selected.date === today ? 'Bugün' : shortDate(selected.date)} · {selected.count} açık görev</strong>
          <span>{dayStatus(selected)}</span>
        </div>
        <p>{selected.unknown && !selected.minutes ? 'Kalan süre belirsiz' :
          (selected.unknown ? 'En az ' : '') + planDuration(selected.minutes) + ' planlandı'}
          {selected.capacity !== null && !selected.rest && <> · {selected.date === today ? 'Hedefe kalan' : 'Hedef'} {planDuration(selected.capacity)}</>}
          {selected.unknown > 0 && selected.minutes > 0 && <> · {selected.unknown} görevin kalan süresi belirsiz</>}</p>
        {selected.count > 0 && <details key={selected.date}>
          <summary>Günün görevlerini gör</summary>
          {selected.items.map(({task,minutes}) => <button key={task.id} type="button" className={styles.link} onClick={() => onTask(task.id)}>
            <span>{task.title}</span><small>{minutes ? planDuration(minutes) : 'Süre belirsiz'}</small><ArrowUpRight size={15}/>
          </button>)}
        </details>}
      </div>
      {suggestions.length ? <>
        <h3>Taşıma önerileri</h3>
        {suggestions.slice(0,expanded ? suggestions.length : 3).map(item => <article key={item.task.id} className={styles.move}>
          <button type="button" className={styles.link} onClick={() => onTask(item.task.id)}>
            <span>{item.task.title}</span><ArrowUpRight size={15}/>
          </button>
          <p>{priorities[item.task.priority]} · {planDuration(item.minutes)}</p>
          <p>{item.reason}</p>
          <div className={styles.line}>
            <strong className={styles.dates}>{shortDate(item.task.plan_date)} <ArrowRight size={15}/> {shortDate(item.date)}</strong>
            <button type="button" className="button secondary small" disabled={busy || sending}
              onClick={() => {setReview(item); setError('');}}>Taşımayı incele</button>
          </div>
        </article>)}
        {suggestions.length > 3 && <button type="button" className="text-button" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? 'Daha az göster' : 'Tüm önerileri gör (' + suggestions.length + ')'}</button>}
      </> : <p>{days.some(day => day.capacity !== null && day.minutes > day.capacity)
        ? 'Yoğun günler için uygun bir taşıma bulamadım. Günlerin görevlerini açıp süreleri kontrol edebilirsin.'
        : 'Şu an taşıma önerisi yok.'}</p>}
      <p className={styles.note}>Süreler açık adımlara ve görevle bağlantılı sayaçlara göre tahmin edilir. Bugün için sadece hedefe kalan süre kullanılır.</p>
    </>}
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
