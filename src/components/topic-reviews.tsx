import {useState} from 'react';
import {ArrowUpRight, CalendarCheck, CalendarPlus, ChevronDown} from 'lucide-react';
import {formatDay} from '@/lib/ui';
import {reviewMinutes, type PlannedReview, type ReviewSuggestion} from '@/lib/topic-reviews';
import styles from './topics.module.css';

function shortDate(day: string, today: string) {
  return day === today ? 'Bugün' : formatDay(day, {day:'numeric', month:'short',
    year:day.slice(0,4) === today.slice(0,4) ? undefined : 'numeric'});
}

function reason(item: ReviewSuggestion, today: string) {
  if (item.reason === 'bookmark') return 'Tekrar için işaretledin';
  return (item.reason === 'first' ? 'İlk tekrar' : 'Sonraki tekrar') + ' · ' + shortDate(item.earliest, today);
}

export function TopicReviews({suggestions, planned, today, busy, onPlan, onOpenTask}: {
  onOpenTask?: (id:string) => void;
  suggestions: ReviewSuggestion[]; planned: Map<string, PlannedReview>; today: string;
  busy: boolean; onPlan: (item: ReviewSuggestion) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [viewPlan, setViewPlan] = useState(false);
  const [showAll, setShowAll] = useState(false);
  if (!suggestions.length && !planned.size) return null;
  const showPlan = !suggestions.length || (viewPlan && planned.size > 0);
  const total = showPlan ? planned.size : suggestions.length;
  const limit = showAll ? total : 3;
  return <section className={styles.reviews} aria-label="Tekrar takvimi">
    <div className={styles.reviewsHeader}>
      <h3><button type="button" aria-expanded={expanded} aria-controls="review-list" onClick={()=>setExpanded(!expanded)}>
        Tekrar takvimi <ChevronDown size={16} aria-hidden="true"/>
      </button></h3>
      <div className={styles.reviewViews}>
        <button type="button" aria-pressed={!showPlan} disabled={!suggestions.length}
          onClick={()=>{setExpanded(true);setViewPlan(false);setShowAll(false)}}>Öneriler <b>{suggestions.length}</b></button>
        <button type="button" aria-pressed={showPlan} disabled={!planned.size}
          onClick={()=>{setExpanded(true);setViewPlan(true);setShowAll(false)}}>Planlı <b>{planned.size}</b></button>
      </div>
    </div>
    <div id="review-list" hidden={!expanded}>
      <p className={styles.reviewIntro}>{showPlan
        ? 'Her konunun en yakın açık tekrar görevi gösteriliyor.'
        : 'Önümüzdeki 7 gün için en erken tekrar tarihi önce gelir. Öneriler, görev olarak kaydedene kadar planına eklenmez.'}</p>
      <ol className={styles.reviewsList}>
        {showPlan ? [...planned.values()].sort((a,b)=>a.task.plan_date.localeCompare(b.task.plan_date)).slice(0,limit)
          .map(({topic,task,count})=><li key={topic.id}>
            <div><strong>{topic.name}</strong><small>{topic.exam} · {topic.subject} · {task.study_type}</small></div>
            <div className={styles.reviewDue}>
              <strong><CalendarCheck size={15} aria-hidden="true"/>{shortDate(task.plan_date,today)} · {task.planned_minutes} dk</strong>
              {task.plan_date<today?<small>Bugüne devretti</small>:count>1&&<small>{count} açık tekrar</small>}
            </div>
            {onOpenTask&&<button type="button" className={styles.schedule} onClick={()=>onOpenTask(task.id)}
              aria-label={topic.name+' tekrar görevini aç'}>Görevi aç <ArrowUpRight size={15} aria-hidden="true"/></button>}
          </li>)
          : suggestions.slice(0,limit).map(item=><li key={item.topic.id}>
            <div><strong>{item.topic.name}</strong>
              <small>{item.topic.exam} · {item.topic.subject} · {reason(item,today)}</small>
            </div>
            <div className={styles.reviewDue}>
              {item.slot?<><strong>{shortDate(item.slot.date,today)} · {reviewMinutes} dk</strong>
                <small>Önerilerle {item.slot.minutes} / {item.slot.target} dk</small></>
                : <small>Uygun gün bulunamadı</small>}
            </div>
            <button type="button" className={styles.schedule} disabled={busy}
              aria-label={item.topic.name+' için '+(item.slot?'öneriyi aç':'gün seç')} onClick={()=>onPlan(item)}>
              <CalendarPlus size={15} aria-hidden="true"/>{item.slot?'Planla':'Gün seç'}
            </button>
          </li>)}
      </ol>
      {total>3&&<button type="button" className="text-button" aria-expanded={showAll} onClick={()=>setShowAll(!showAll)}>
        {showAll?'İlk üçünü göster':'Tümünü göster ('+total+')'}
      </button>}
    </div>
  </section>;
}
