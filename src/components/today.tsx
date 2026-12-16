'use client';

import {useEffect, useState, type CSSProperties} from 'react';
import {ArrowUpRight, ChartNoAxesCombined, CircleCheck, Compass, History, Maximize2, Pause, Play, Timer} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {isCarriedTask} from '@/lib/task-lifetime';
import {taskProgress, timeProgress} from '@/lib/progress';
import {secondsByDay, sessionSeconds} from '@/lib/timing';
import {clockText, duration, formatDay, localDate, type CommandFn} from '@/lib/ui';
import {useChartTooltip} from './chart-tooltip';
import type {PageId} from './dashboard';
import {PracticeOverview} from './practice-overview';
import {TodayTasks} from './today-tasks';
import {Card, LinkButton, Ring} from './primitives';
import {TodayCalendar} from './today-calendar';
import {YksCountdown} from './yks-countdown';
import coachStyles from './coach-home.module.css';

type LatestAnalysis = {start:string; end:string; stale:boolean};
const reportDates = new Intl.DateTimeFormat('tr-TR', {day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});

function AnalysisSummary({report,onOpen}:{report:LatestAnalysis;onOpen:()=>void}) {
  const {start,end,stale} = report;
  return <Card className="today-widget today-analysis-card">
    <div className="today-analysis-layout">
      <h2><ChartNoAxesCombined aria-hidden="true"/>Son iki haftalık analiz</h2>
      <span className="today-analysis-range">{reportDates.formatRange(new Date(start),new Date(end))}</span>
      <span className="today-analysis-status" data-stale={stale}>
        {stale ? <History size={16} aria-hidden="true"/> : <CircleCheck size={16} aria-hidden="true"/>}
        {stale ? 'Kayıtlar değişti' : 'Güncel'}
      </span>
      <button type="button" className="today-widget-link" onClick={onOpen}>Raporu aç <ArrowUpRight size={17} aria-hidden="true"/></button>
    </div>
  </Card>;
}

export function Today({state, preview, command, busy, offset, go, openTimer, expandTimer, addTask, onTask, openExamDateSettings, openPractice}: {
  state: AppState;
  preview: boolean;
  command: CommandFn;
  busy: boolean;
  offset: number;
  go: (page: PageId, settingsTab?: 'plan' | 'connections') => void;
  openTimer: () => void;
  expandTimer: (source: HTMLElement) => void;
  addTask: () => void;
  onTask: (id: string) => void;
  openExamDateSettings: () => void;
  openPractice: () => void;
}) {
  const modules=state.education?.profile?.modules;
  const yks=state.education?.profile?.yks_goal??true;
  const tooltip = useChartTooltip();
  const [latestAnalysis, setLatestAnalysis] = useState<LatestAnalysis|null>(null);
  useEffect(()=>{
    if(!state.authenticated||preview)return;
    const controller=new AbortController();
    void fetch('/api/analysis',{cache:'no-store',signal:controller.signal}).then(async response=>{
      if(!response.ok)return;
      const result=await response.json() as {reports?:Array<{start_date:string;end_date:string;status:string;stale:boolean}>};
      const latest=result.reports?.find(report=>report.status==='completed'&&
        Date.parse(report.end_date+'T12:00:00Z')-Date.parse(report.start_date+'T12:00:00Z')===13*86400000);
      if(!controller.signal.aborted&&latest)setLatestAnalysis({start:latest.start_date,end:latest.end_date,stale:latest.stale});
    }).catch(()=>{});
    return()=>controller.abort();
  },[state.authenticated,preview]);
  const [now, setNow] = useState(() => Date.now());
  const activeSession = state.sessions.find(session => session.status !== 'finished');

  const elapsed = activeSession ? sessionSeconds(activeSession, now + offset) : 0;
  const dialSeconds = activeSession?.mode === 'countdown'
    ? Math.max(0, (activeSession.target_seconds ?? 0) - elapsed) : elapsed;
  const dialTime = dialSeconds >= 3600
    ? clockText(dialSeconds)
    : String(Math.floor(dialSeconds / 60)).padStart(2, '0') + ':' + String(dialSeconds % 60).padStart(2, '0');
  const countdownDone = activeSession?.mode === 'countdown' && dialSeconds === 0;
  const canToggleTimer = activeSession && !countdownDone;
  useEffect(() => {
    if (activeSession?.status !== 'running' || countdownDone) return;
    const frame = window.requestAnimationFrame(() => setNow(Date.now()));
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {window.cancelAnimationFrame(frame); window.clearInterval(interval);};
  }, [activeSession?.id, activeSession?.status, countdownDone]);
  const dialStatus = !activeSession ? 'Başlamaya hazır'
    : countdownDone ? 'Hedef süre doldu'
    : activeSession.status === 'paused' ? 'Duraklatıldı' : 'Çalışıyor';
  const dialMode = activeSession?.mode === 'countdown' ? 'Geri sayım' : activeSession ? 'Kronometre' : '';
  const tickCount = activeSession?.mode === 'countdown' && activeSession.target_seconds
    ? Math.round(Math.min(1, elapsed / activeSession.target_seconds) * 60)
    : activeSession ? Math.floor(elapsed % 60) : 0;
  const today = localDate(new Date(), state.settings?.timezone);
  const tasks = state.tasks.filter(task => task.plan_date === today || isCarriedTask(task, today))
    .sort((a, b) => Number(a.plan_date !== today) - Number(b.plan_date !== today) || a.position - b.position || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const plan = state.day_plans.filter(item => item.plan_date === today).sort((a, b) => b.version - a.version)[0];
  const target = plan?.target_minutes ?? state.settings?.weekday_targets[(new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7] ?? state.settings?.daily_target_minutes ?? 360;
  const factors = plan?.difficulty_factors ?? state.settings?.difficulty_factors ?? {easy: 1, medium: 1.25, hard: 1.5};
  const progress = taskProgress(tasks, factors);
  const totals = secondsByDay(state, state.settings?.timezone ?? 'Europe/Istanbul', Date.parse(state.server_now));
  const seconds = totals[today] ?? 0;
  const time = timeProgress(seconds, target);
  const completed = tasks.filter(task => task.progress === 1).length;
  const taskStatus = tasks.length ? completed === tasks.length ? 'Hepsi tamam ✓' : `${tasks.length - completed} görev kaldı` : null;
  const remainingSeconds = Math.max(0, target * 60 - seconds);
  const timeStatus = target > 0 ? remainingSeconds > 0 ? `Hedefe ${duration(Math.ceil(remainingSeconds / 60) * 60)} kaldı` : 'Hedef tamam ✓' : null;
  const days = Array.from({length: 7}, (_, index) => {
    const date = new Date(today + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() - 6 + index);
    return date.toISOString().slice(0, 10);
  });
  const max = Math.max(target * 60, ...days.map(day => totals[day] ?? 0), 1);
  const hourStep = Math.max(1, Math.ceil(max / 3600 / 4));
  const chartHours = hourStep * 4;
  const chartMax = chartHours * 3600;
  const hourLevels = Array.from({length: 5}, (_, index) => index * hourStep);
  const weekTotal = days.reduce((sum, day) => sum + (totals[day] ?? 0), 0);

  return <>
    <div className="overview-grid">
      <Card className="daily-card" title="Bugün ne kadar ilerledin?" eyebrow="GÜNLÜK ÖZET" action={<span className="pill">{completed} / {tasks.length} görev</span>}>
        <div className="neon-metrics">
          <Ring value={progress} showLegend={false} rounded label="Görevler" detail={tasks.length ? completed + ' / ' + tasks.length + ' tamamlandı' : 'İlk görevini ekle'} status={taskStatus}/>
          <Ring value={time} showLegend={false} rounded color={1} label="Net çalışma süresi" detail={duration(seconds) + ' / ' + duration(target * 60)} status={timeStatus}/>
        </div>
        {state.authenticated&&state.configured&&!preview&&<button type="button" className={coachStyles.link} onClick={()=>go('coach')}>
          <Compass size={18}/><span>{state.day_marks.some(mark=>mark.mark_date===today&&mark.kind==='rest')?'Dinlenme günün · Haftana göz at':
            activeSession?'Çalışmadan sonra ne yapmalıyım?':!remainingSeconds&&target>0?'Hedef tamam · Haftanı değerlendir':
            'Bugün '+Math.min(60,Math.ceil(remainingSeconds/60)||30)+' dakikada ne yapabilirim?'}</span>
          <strong>Koçum <ArrowUpRight size={15}/></strong></button>}
      </Card>
      {((modules?.timer??true)||activeSession)&&<Card className="focus-card gradient-card" eyebrow="ÇALIŞMA ZAMANI" action={<span className="focus-card-status" role="status"><i aria-hidden="true" className={activeSession?.status === 'running' && !countdownDone ? 'is-running' : ''}/>{dialStatus}</span>}>
        <div className="focus-card-scene">
          <div className="focus-dial" role="timer" aria-live="off" aria-label={(dialMode || 'Çalışma sayacı') + ': ' + dialTime + '. ' + dialStatus}>
            <div className="focus-dial-ticks" aria-hidden="true">
              {Array.from({length: 60}, (_, index) => <span
                key={index}
                className={'focus-dial-tick' + (index % 5 === 0 ? ' is-major' : '') + (index < tickCount || (!activeSession && index === 0) ? ' is-lit' : '') + (activeSession && index === tickCount % 60 ? ' is-current' : '')}
                style={{'--tick-angle': index * 6 + 'deg'} as CSSProperties}
              />)}
            </div>
            <div className="focus-dial-face" aria-hidden="true">
              <Timer size={16}/>
              {dialMode && activeSession?.mode !== 'countdown' && <span className="focus-dial-mode">{dialMode}</span>}
              <strong className={dialTime.length > 5 ? 'is-long' : ''}>{dialTime}</strong>
              <small>{dialTime.length > 5 ? 'saat : dakika : saniye' : 'dakika : saniye'}</small>
            </div>
          </div>
          {canToggleTimer && <div className="focus-card-copy">
            <h3>{activeSession.title}</h3>
            <p>{activeSession.status === 'paused' ? 'Hazır olduğunda kaldığın yerden sürdür.' : 'Çalışma süren kaydediliyor.'}</p>
          </div>}
          <div className="focus-card-actions">
            {canToggleTimer && <button className="button primary" type="button" disabled={busy}
              onClick={() => void command(activeSession.status === 'running' ? 'timer.pause' : 'timer.resume', {id: activeSession.id, expected_revision: activeSession.revision})}>
              {activeSession.status === 'running'
                ? <><Pause size={16} fill="currentColor" aria-hidden="true"/>Duraklat</>
                : <><Play size={16} fill="currentColor" aria-hidden="true"/>Sürdür</>}
            </button>}
            <button type="button" className={canToggleTimer ? 'button secondary' : 'button primary'}
              aria-label={activeSession ? 'Sayaç — çalışma sayacını aç' : undefined} aria-haspopup="dialog"
              disabled={!state.authenticated} onClick={openTimer}>
              {activeSession ? 'Sayaç' : <><Play size={16} fill="currentColor" aria-hidden="true"/>Sayacı başlat</>}
            </button>
            <button className="button secondary focus-card-expand" type="button" aria-label="Sayacı büyüt" title="Sayacı büyüt"
              onClick={event => expandTimer(event.currentTarget.closest<HTMLElement>('.focus-card') ?? event.currentTarget)}>
              <Maximize2 size={18} aria-hidden="true"/>
            </button>
          </div>
        </div>
      </Card>}
    </div>

    <div className="content-grid today-primary-grid">
      <div className="column">
        {(modules?.tasks??true)&&<TodayTasks key={today} state={state} tasks={tasks} today={today} completed={completed}
          remainingSeconds={target > 0 && (plan || state.settings) ? remainingSeconds : null}
          preview={preview} command={command} busy={busy} openTimer={openTimer} addTask={addTask}
          onTask={onTask} allTasks={() => go('tasks')}/>}
        {(modules?.statistics??true)&&<Card className={'rhythm-card today-rhythm-card'+(weekTotal===0?' is-empty-week':'')} title="Çalışma ritmin" eyebrow="SON 7 GÜN" action={<LinkButton onClick={() => go('stats')}>İstatistikler</LinkButton>}>
          <div className="rhythm-summary-row">
            <div className="chart-summary"><strong>{duration(weekTotal)}</strong><span>toplam net çalışma</span></div>
            {target > 0 && <span className="rhythm-goal-key"><i aria-hidden="true"/>Bugünün hedefi <strong>{duration(target * 60)}</strong></span>}
          </div>
          <div className="rhythm-chart">
            <div className="rhythm-axis" aria-hidden="true">{hourLevels.map(hours => <span key={hours} data-hours={hours} style={{bottom: 100 * hours / chartHours + '%'}}>{hours} sa</span>)}</div>
            <div className="rhythm-scroll" role="region" aria-label={weekTotal===0?'Günlük çalışma grafiği':'Günlük çalışma grafiği; tüm günleri görmek için yatay kaydırabilirsin'} tabIndex={0}>
              <div className="week-chart" role="group" aria-label={'Son yedi gün toplam çalışma ' + duration(weekTotal)}>
                <div className="rhythm-levels" aria-hidden="true">
                  {hourLevels.map(hours => <span key={hours} className="rhythm-level-line" style={{bottom: 100 * hours / chartHours + '%'}}/>)}
                  {target > 0 && <span className="rhythm-goal-line" style={{bottom: 100 * target * 60 / chartMax + '%'}}/>}
                </div>
                {days.map(day => <button type="button" className={'day-bar ' + (day === today ? 'current' : '')} key={day} {...tooltip.triggerProps(day, {
                  title: formatDay(day, {day: 'numeric', month: 'long'}),
                  value: totals[day] ? duration(totals[day]) : 'Kayıt yok',
                  context: 'Net çalışma süresi',
                  note: day === today ? target > 0 ? `Bugün · Günlük hedefinin %${Math.round(100 * (totals[day] ?? 0) / (target * 60))} kadarı` : 'Bugün' : undefined,
                })}>
                  <span className="bar-value">{totals[day] ? duration(totals[day]) : '—'}</span>
                  <span className="bar-track"><span style={{height: Math.max(0, 100 * (totals[day] ?? 0) / chartMax) + '%'}}/></span>
                  <span className="rhythm-day"><b>{new Intl.DateTimeFormat('tr-TR', {weekday: 'short', timeZone: 'UTC'}).format(new Date(day + 'T12:00:00Z'))}</b><small>{day === today ? 'Bugün' : formatDay(day, {day: 'numeric', month: 'short'})}</small></span>
                </button>)}
              </div>
            </div>
          </div>
          <p className="rhythm-scroll-hint">Tüm günleri görmek için grafiği yatay kaydır.</p>
          <p className="footnote">— Kayıt olmayan günler. Henüz çalışma yapılmadığı anlamına gelmez.</p>
        </Card>}
      </div>
      <div className="column">
        <TodayCalendar authenticated={state.authenticated} onOpenSettings={() => go('settings', 'connections')}/>
        {yks&&<YksCountdown examDate={state.settings?.exam_date ?? null} preview={preview} examYear={state.settings?.exam_year ?? 2027} onSetDate={openExamDateSettings}/> }
        {latestAnalysis&&<AnalysisSummary report={latestAnalysis} onOpen={()=>go('analysis')}/>}
        {yks&&(modules?.statistics??true)&&<div className="today-practice-card"><PracticeOverview state={state} preview={preview} command={command} busy={busy} onOpen={openPractice}/></div>}
      </div>
    </div>


    {tooltip.tooltip}
  </>;
}



