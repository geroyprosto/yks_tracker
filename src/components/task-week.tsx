import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {firstPlanDay, lastPlanDay, planDuration, weekOf} from '@/lib/task-week';
import {formatDay} from '@/lib/ui';
import {addCalendarDays} from '@/lib/yks-countdown';
import styles from './tasks.module.css';

const shortDays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

export function TaskWeek({state, date, today, select}: {
  state: AppState; date: string; today: string; select: (day: string) => void;
}) {
  const week = weekOf(date, today, state);
  if (!week) return null;
  const {days, selectedDay, minutes} = week;
  const {target} = selectedDay;
  const max = Math.max(...days.map(d => d.minutes), 1);
  const first = days[0].date, last = days[6].date;
  const start = formatDay(first, {
    day: 'numeric', month: first.slice(5, 7) !== last.slice(5, 7) ? 'short' : undefined,
    year: first.slice(0, 4) !== last.slice(0, 4) ? 'numeric' : undefined,
  });
  const end = formatDay(last, {day: 'numeric', month: 'short', year: 'numeric'});
  const previous = addCalendarDays(date, -7), next = addCalendarDays(date, 7);
  return <section className={styles.week} aria-label="Haftalık görev planı">
    <div className={styles.weekHeading}>
      <button type="button" className="icon-button" aria-label="Önceki hafta" disabled={!previous || previous < firstPlanDay}
        onClick={() => previous && select(previous)}><ChevronLeft size={18}/></button>
      <h2>{start} – {end}</h2>
      <button type="button" className="icon-button" aria-label="Sonraki hafta" disabled={!next || next > lastPlanDay}
        onClick={() => next && select(next)}><ChevronRight size={18}/></button>
      <span className={styles.weekTotal}>Haftalık plan <strong>{planDuration(minutes)}</strong></span>
      <button type="button" className="text-button" disabled={date === today} onClick={() => select(today)}>Bugüne dön</button>
    </div>
    <div className={styles.days}>
      {days.map((d, i) => {
        const label = formatDay(d.date) + (d.total ? ' · ' + d.done + '/' + d.total + ' görev tamamlandı · ' + planDuration(d.minutes)
          : d.minutes ? ' · Alt görevler · ' + planDuration(d.minutes) : ' · Görev yok');
        return <button key={d.date} type="button" aria-pressed={d.date === date} aria-current={d.date === today ? 'date' : undefined}
          aria-label={label} title={label} onClick={() => select(d.date)}>
          <span>{shortDays[i]} <b>{Number(d.date.slice(-2))}</b></span>
          <span className={styles.track} aria-hidden="true"><i style={{width: 100 * d.minutes / max + '%'}}/></span>
          <small>{d.total ? d.done + '/' + d.total : '–'}<span>{d.total || d.minutes ? ' · ' + planDuration(d.minutes) : ''}</span></small>
        </button>;
      })}
    </div>
    <p className={styles.forecast} role="status">
      <span>{formatDay(date, {day:'numeric',month:'long'})} · <strong>{planDuration(selectedDay.minutes)} planlandı</strong></span>
      <span className={styles.mobileMinutes}>Hafta · {planDuration(minutes)}</span>
      {date>=today && target != null && target > 0 && <span data-over={selectedDay.minutes > target}>
        {selectedDay.minutes === target ? 'Plan hedefle eşit' : selectedDay.minutes > target
          ? 'Günlük hedefin ' + planDuration(selectedDay.minutes - target) + ' üzerinde'
          : 'Planın günlük hedefin ' + planDuration(target - selectedDay.minutes) + ' altında'}
      </span>}
    </p>
  </section>;
}
