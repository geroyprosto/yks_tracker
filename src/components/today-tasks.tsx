'use client';

import {useId, useRef, useState} from 'react';
import {ArrowUpRight, Check, ChevronDown, Clock3, ListChecks, ListTodo, Play, Plus, RotateCcw, Timer} from 'lucide-react';
import type {AppState, Task} from '@/lib/domain/types';
import {compareTaskPriority, nextStudyOptions, studyTimeChoices} from '@/lib/next-study';
import {durationOptions, taskCardTitle} from '@/lib/daily-tasks';
import {subjectColor} from '@/lib/subject-color';
import {isCarriedTask, taskExpirationDay} from '@/lib/task-lifetime';
import {formatDay, type CommandFn} from '@/lib/ui';
import {NextStudy, useStudyTimer} from './next-study';
import {Empty, LinkButton} from './primitives';
import subjectStyles from './subject-color.module.css';
import styles from './today-tasks.module.css';

type Props = {
  state: AppState;
  tasks: Task[];
  reviews: Task[];
  completed: number;
  today: string;
  remainingSeconds: number | null;
  preview: boolean;
  busy: boolean;
  command: CommandFn;
  openTimer: () => void;
  addTask: () => void;
  onTask: (id: string) => void;
  allTasks: () => void;
};

type Filter = 'all' | 'pending' | 'completed';

function TaskTimer({state, today, task, remainingSeconds, busy, command, openTimer}:
  Pick<Props, 'state' | 'today' | 'remainingSeconds' | 'busy' | 'command' | 'openTimer'> & {task: Task}) {
  const [choice, setChoice] = useState<number>();
  const {start, error, clearError} = useStudyTimer({command, busy, openTimer});
  if (state.education?.profile?.modules.timer === false) return null;
  if (state.sessions.some(session => session.status !== 'finished')) {
    return <button type="button" className={styles.play} onClick={openTimer}><Timer size={17}/>Sayaca dön</button>;
  }
  const {choices, preferred} = studyTimeChoices(remainingSeconds);
  const suggestion = nextStudyOptions(state, today, preferred).find(option => option.task.id === task.id);
  if (!suggestion) return null;

  const {estimate} = suggestion;
  const times = durationOptions(...choices, estimate ?? suggestion.minutes);
  const minutes = choice && times.includes(choice) ? choice : estimate ?? suggestion.minutes;
  return <>
    <div className={styles.timer}>
      <label>
        <Clock3 size={16}/>
        <select aria-label="Çalışma süresi" value={minutes} onChange={event => {
          setChoice(Number(event.target.value));
          clearError();
        }}>
          {times.map(value => <option key={value} value={value}>{value} dk</option>)}
        </select>
        <ChevronDown size={15}/>
      </label>
      <button type="button" className={styles.play} disabled={busy} onClick={() => void start({...suggestion, minutes})}>
        <Play size={16} fill="currentColor" aria-hidden="true"/>Başla
      </button>
    </div>
    {error && <p role="alert" className="error-text">{error}</p>}
  </>;
}

type RowProps = Pick<Props,'today' | 'busy' | 'state' | 'preview' | 'command' | 'remainingSeconds' | 'openTimer' | 'onTask'> & {
  task: Task;
  expanded: boolean;
  justFinished: boolean;
  toggle: () => void;
  update: (task: Task, steps: Task['steps'], progress?: number) => void;
};

function TaskRow({task, expanded, justFinished, toggle, update, today, busy, preview, onTask, ...timer}: RowProps) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const done = task.progress === 1;
  const count = task.steps.filter(step => step.completed).length;
  const disabled = preview || busy;
  const hasDetails = !preview || Boolean(task.notes || task.resource || task.completion_criteria || task.steps.length);
  function reveal() {
    toggle();
    if (!expanded) requestAnimationFrame(() => {
      // Keep the last row's controls in reach without losing the title of a long task.
      const item = row.current;
      if (!item) return;
      const limit = item.parentElement?.clientHeight ?? window.innerHeight;
      item.scrollIntoView({block: item.offsetHeight > limit ? 'start' : 'nearest'});
    });
  }
  return <div ref={row} className={'task-line '+styles.row} data-expanded={expanded} data-done={done}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !expanded || event.target instanceof HTMLSelectElement) return;
      toggle();
      trigger.current?.focus();
    }}>
    <button type="button" className={'check-button '+styles.check+(done?' checked':'')} aria-pressed={done} data-celebrate={justFinished}
      aria-label={task.title+(done?' tamamlamasını geri al':' görevini tamamla')} disabled={disabled}
      onClick={() => update(task, task.steps.map(step => ({...step, completed: !done})), done ? 0 : 1)}>
      <span aria-hidden="true"><Check size={17} strokeWidth={3}/>{done && <RotateCcw size={16} strokeWidth={2.5}/>}</span>
    </button>
    <button type="button" className={styles.toggle} ref={trigger} aria-expanded={expanded} aria-controls={id} disabled={!hasDetails} onClick={reveal}>
      <span className={styles.info}>
        <strong>{taskCardTitle(task)}</strong>
        <small>
          <span className={subjectStyles.subjectLabel} data-subject-color={subjectColor(task.subject)}>
            {task.exam} {task.subject ?? 'Plansız'}
          </span>
          <span>{task.study_type}</span>
          {task.priority === 'high' && !isCarriedTask(task, today) && <span className="priority">Öncelikli</span>}
          {task.steps.length > 0 && <span className={styles.stepCount}><ListChecks size={15}/>{count}/{task.steps.length}</span>}
          {isCarriedTask(task, today) && <span>Öncelikli · {formatDay(taskExpirationDay(task), {day:'numeric', month:'short'})} tarihinde silinir</span>}
        </small>
      </span>
      {task.planned_minutes > 0 && <span className={styles.time}><Clock3 size={15}/>{task.planned_minutes} dk</span>}
      {hasDetails && <ChevronDown className={styles.arrow} size={18} aria-hidden="true"/>}
    </button>
    <div id={id} className={styles.details} hidden={!expanded}>
      {expanded && <>
        {task.notes && <p>{task.notes}</p>}
        {task.resource && <p><b>Kaynak</b> {task.resource}</p>}
        {task.completion_criteria && <p><b>Hedef</b> {task.completion_criteria}</p>}
        {task.steps.length > 0 && <div className={styles.steps}>
          {task.steps.map(step => <label key={step.id}>
            <input type="checkbox" disabled={disabled} checked={step.completed} onChange={event =>
              update(task, task.steps.map(s => s.id === step.id ? {...s, completed:event.target.checked} : s))}/>
            <span>{step.title}</span>
          </label>)}
        </div>}
        {!preview && <div className={styles.actions}>
          <button type="button" className={styles.open} onClick={() => onTask(task.id)}>Görevi aç<ArrowUpRight size={16}/></button>
          {!done && <TaskTimer {...timer} today={today} task={task} busy={busy}/>}
        </div>}
      </>}
    </div>
  </div>;
}

export function TodayTasks({tasks, reviews, completed, addTask, allTasks, ...props}: Props) {
  const {state, preview, busy, command} = props;
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string>();
  const [last, setLast] = useState<Task>();
  const matches = (task: Task) => filter === 'all' || (filter === 'completed' ? task.progress === 1 : task.progress < 1);
  const visible = tasks.filter(matches).sort(compareTaskPriority);
  const reviewRows = reviews.filter(matches).sort(compareTaskPriority);
  const finished = completed === tasks.length && completed > 0;
  const filters = [
    {id:'all', label:'Tümü', count:tasks.length},
    {id:'pending', label:'Bekleyen', count:tasks.length-completed},
    {id:'completed', label:'Tamamlanan', count:completed},
  ] as const;
  // Only undo our own last completion, never overwrite subsequent edits or a server rollback.
  const recent = last && state.tasks.find(task => task.id === last.id && task.revision === last.revision + 1 && task.progress === 1);
  function update(task: Task, steps: Task['steps'], progress?: number) {
    if (busy || preview) return;
    const restore = progress === 0 && recent?.id === task.id ? last : undefined;
    const change = progress === undefined ? {steps} : {progress:restore?.progress ?? progress, steps:restore?.steps ?? steps};
    const completing = progress === 1 || (progress === undefined && steps.every(step => step.completed));
    void command('task.update', {id:task.id, expected_revision:task.revision, ...change}, {
      onAccepted: () => setLast(completing ? task : undefined),
    });
  }

  return <section className={'card tasks-summary-card '+styles.widget} aria-label="Bugünün görevleri">
    <header className={styles.heading}>
      <span className={styles.ring} data-finished={finished} aria-hidden="true">
        <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="20"/>
          <circle cx="22" cy="22" r="20" pathLength="100" strokeDasharray={(tasks.length ? completed/tasks.length*100 : 0)+' 100'} opacity={completed ? 1 : 0}/>
        </svg>
        {finished ? <Check size={22}/> : <ListChecks size={21}/>}
      </span>
      <h2>Bugünün görevleri</h2>
      <button type="button" className={styles.add} disabled={preview} onClick={addTask} aria-label="Görev ekle">
        <Plus size={18}/><span>Görev ekle</span>
      </button>
    </header>
    {tasks.length > 0 && <div className={styles.filters} role="group" aria-label="Bugünün görevlerini filtrele">
      {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id}
        onClick={() => {setFilter(item.id); setExpanded(undefined);}}>{item.label}<span>{item.count}</span></button>)}
    </div>}
    {!preview && !finished && tasks.length > 0 && filter !== 'completed' &&
      !state.sessions.some(session => session.status !== 'finished') && <NextStudy {...props}/>}
    {tasks.length === 0 && !reviews.length ? <Empty icon={<ListTodo size={27}/>} title="Bugün için temiz bir sayfa"
      text="Çalışmak istediğin konuyu ilk görevine dönüştür."
      action={<button className="text-button" disabled={preview} onClick={addTask}>İlk görevimi oluştur<ArrowUpRight size={16}/></button>}/> :
      !visible.length && reviewRows.length ? null : visible.length === 0 ? <p className={styles.empty}>{filter === 'completed'
        ? 'Tamamladığın görevler burada görünecek.' : 'Bugünün tüm görevleri tamamlandı.'}</p> :
      <div className={'task-preview '+styles.list} role="region" aria-label="Bugünün görev listesi" tabIndex={0}>
        {visible.map(task => <TaskRow key={task.id} {...props} task={task} expanded={expanded === task.id} justFinished={recent?.id === task.id}
          toggle={() => setExpanded(expanded === task.id ? undefined : task.id)} update={update}/>)}
      </div>}
    {reviewRows.length > 0 && <details className={styles.reviews} open={!visible.length}>
      <summary>Alt görevler · Tekrarlar ({reviewRows.filter(t => t.progress === 1).length}/{reviewRows.length})</summary>
      {reviewRows.map(task => <TaskRow key={task.id} {...props} task={task} expanded={expanded === task.id}
        justFinished={recent?.id === task.id} toggle={() => setExpanded(expanded === task.id ? undefined : task.id)} update={update}/>)}
    </details>}
    <footer className={styles.footer}>
      <span aria-live="polite">{finished ? (reviews.length ? 'Ana görevler tamamlandı' : 'Tüm görevler tamamlandı') : completed+' tamamlandı · '+(tasks.length-completed)+' seni bekliyor'}</span>
      {recent && <button type="button" disabled={busy} className={styles.undo} title={recent.title}
        onClick={() => update(recent, recent.steps, 0)}><RotateCcw size={15}/>Geri al</button>}
      <LinkButton onClick={allTasks}>Tüm görevler</LinkButton>
    </footer>
  </section>;
}
