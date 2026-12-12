'use client';

import {useMemo, useRef, useState} from 'react';
import {ArrowRight, ArrowUpRight, BookOpenCheck, CalendarDays, CalendarPlus, ChartNoAxesColumn,
  CheckCircle2, ChevronRight, Compass, Coffee, GraduationCap, Layers3, ListChecks, MessageCircle,
  Send, ShieldCheck, Sparkles, Timer, X} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {formatDay, type CommandFn} from '@/lib/ui';
import {answerCoach} from '@/lib/coach-answers';
import {coachEvidence} from '@/lib/coach-evidence';
import {coachFocusLabels, type CoachFocus} from '@/lib/coach-focus';
import {blockFields, blockTask, coachPlan, completedToday, defaults, focusCourses, parsePreferences, signalBlock, weeklyAdditions,
  type CheckIn, type CoachBlock, type Preferences} from '@/lib/coach-plan';
import {coachWeek} from '@/lib/coach-week';
import {useCoachMedicine} from './use-coach-medicine';
import {CoachOrbit} from './coach-orbit';
import {CoachDaily} from './coach-daily';
import {CoachBalance} from './coach-balance';
import {CoachEvidence} from './coach-evidence';
import {CoachWeek} from './coach-week';
import {Modal} from './modal';
import {TaskForm, type TaskInput} from './tasks';
import styles from './coach.module.css';

type Props={
  state:AppState; today:string; owner:string|null; check:CheckIn|null; saveCheck:(value:CheckIn|null)=>void;
  command:CommandFn; busy:boolean; openTimer:()=>void; onSettings:()=>void;
  onTask:(id:string)=>void; onTopic:(id:string)=>void; onExam:(id:string)=>void; onDay:(date:string)=>void;
  onAnalysis:(focus:CoachFocus)=>void;
};
type Draft={initial:TaskInput; date:string; block:CoachBlock};
const tabs=[
  {id:'daily',label:'Bugünkü planım',short:'Bugün',icon:Compass},
  {id:'schedule',label:'7 günlük plan',short:'7 gün',icon:CalendarDays},
  {id:'report',label:'Haftalık özet',short:'Özet',icon:ChartNoAxesColumn},
  {id:'ask',label:'Koça sor',short:'Koça sor',icon:MessageCircle},
] as const;
type View=typeof tabs[number]['id'];

const typePreference='yksim-coach-large-type';
function useLargeType(){
  const [large,setLarge]=useState(()=>{
    try{return localStorage.getItem(typePreference)==='1';}catch{return false;}
  });
  const toggle=()=>{
    setLarge(!large);
    try{
      if(large)localStorage.removeItem(typePreference);
      else localStorage.setItem(typePreference,'1');
    }catch{ /* The size still applies for this visit when storage is disabled. */ }
  };
  return [large,toggle] as const;
}

export function Coach({state,today,owner,check,saveCheck,command,busy,openTimer,onSettings,onTask,onTopic,onExam,onDay,onAnalysis}:Props){
  const [largeType,toggleType]=useLargeType();
  const [view,setView]=useState<View>('daily');
  const [draft,setDraft]=useState<Draft|null>(null);
  const [skipped,setSkipped]=useState<string[]>([]);
  const [notice,setNotice]=useState('');
  const [question,setQuestion]=useState('');
  const [asked,setAsked]=useState('');
  const [starting,setStarting]=useState(false);
  const startingRef=useRef(false);
  const workspace=useRef<HTMLDivElement>(null);
  const evidence=useRef<HTMLDivElement>(null);
  const key=owner?'yksim-coach-v1:'+owner:null;
  const [remembered,setRemembered]=useState(()=>{
    try{return key?parsePreferences(localStorage.getItem(key)):null;}catch{return null;}
  });
  const profile=state.education?.profile;
  const canPlan=profile?.modules.tasks!==false;
  const canStart=profile?.modules.timer!==false;
  const yks=profile?.yks_goal!==false;
  const allowExam=yks && profile?.modules.results!==false;
  const preferred=remembered??defaults;
  const now=Date.parse(state.server_now);
  const medicine=useCoachMedicine(state);
  const courses=useMemo(()=>focusCourses(state),[state]);
  const signals=useMemo(()=>[...medicine,...coachEvidence(state,today)],[state,today,medicine]);
  const plan=useMemo(()=>coachPlan(state,today,now,
    !allowExam && preferred.focus==='exam'?{...preferred,focus:'balance'}:preferred,
    !allowExam && check?.focus==='exam'?{...check,focus:'balance'}:check,signals,skipped),
    [state,today,now,allowExam,preferred,check,signals,skipped]);
  const {active,rest}=plan;
  const {balance}=plan;
  const additions=useMemo(()=>weeklyAdditions(state,today,plan,balance.days,signals),[state,today,plan,balance,signals]);
  const week=useMemo(()=>coachWeek(state,today,now),[state,today,now]);
  const answer=asked?answerCoach(asked,plan,week,signals,balance.suggestions.length):null;
  const changeView=(next:View|'priorities')=>{
    setView(next==='priorities'?'daily':next);
    setNotice('');
    requestAnimationFrame(()=>{
      const panel=next==='priorities'?evidence.current:workspace.current;
      panel?.focus({preventScroll:true});
      if(panel && (next==='priorities' || panel.getBoundingClientRect().top<0)){
        panel.scrollIntoView({block:'start'});
      }
    });
  };
  const apply=(prefs:Preferences,minutes:number,remember?:boolean,courseId?:string)=>{
    const {rhythm,focus}=prefs;
    saveCheck({day:today,minutes,baseline:plan.done,rhythm,focus,courseId});
    setSkipped([]);
    changeView('daily');
    setNotice(minutes+' dakikalık planın hazır.');
    if(key && remember!==undefined){
      try{
        if(remember)localStorage.setItem(key,JSON.stringify({rhythm,focus}));
        else localStorage.removeItem(key);
        setRemembered(remember?{rhythm,focus}:null);
      }catch{setNotice('Plan güncellendi. Tarayıcıdaki tercihler değiştirilemedi.');}
    }
  };
  const reset=()=>{
    setSkipped([]);saveCheck(null);setRemembered(null);setNotice('Varsayılan planına döndün.');
    try{if(key)localStorage.removeItem(key);}catch{setNotice('Tarayıcıda kayıtlı tercihler silinemedi.');}
  };
  const start=async(block:CoachBlock)=>{
    if(!canStart||busy||active||rest||startingRef.current)return;
    startingRef.current=true;
    setStarting(true);
    try{
      if(await command('timer.start',{...blockFields(state,block),task_id:block.task?.id??null,
        mode:'countdown',target_seconds:block.minutes*60}))openTimer();
    }finally{startingRef.current=false;setStarting(false);}
  };
  const preview=(block:CoachBlock,date:string)=>{
    if(!canPlan)return;
    const existing=block.task??blockTask(state,block,today);
    if(existing){onTask(existing.id);return;}
    setDraft({date,block,initial:{...blockFields(state,block),exam:block.exam,priority:'normal',difficulty:'medium',
      planned_minutes:block.minutes,notes:'',steps:block.steps.map(title=>({title:title.slice(0,240).replace(/[\uD800-\uDBFF]$/,''),id:crypto.randomUUID(),completed:false}))}});
  };
  const duplicate=draft&&blockTask(state,draft.block,today);
  const alreadyDone=draft&&completedToday(state,draft.block,today);
  const reply=useRef<HTMLDivElement>(null);
  const ask=(text:string)=>{
    setAsked(text.trim());setQuestion('');
    requestAnimationFrame(()=>reply.current?.scrollIntoView({block:'nearest'}));
  };
  const questions=[{label:'Bugün ne çalışayım?',icon:ListChecks},{label:'20 dakikam var',icon:Timer},{label:'Yorgunum, nasıl başlayayım?',icon:Coffee},
    ...(canPlan?[{label:'Yetişmeyen görevlerim var',icon:Layers3}]:[]),...(allowExam?[{label:'Denemelerim nasıl?',icon:GraduationCap}]:[]),
    {label:'Bu hafta nasıl ilerledim?',icon:ChartNoAxesColumn}];
  const focus=view==='report'?'progress':answer?.focus??'priorities';
  return <div className={styles.workspace} data-large={largeType} ref={workspace} tabIndex={-1}>
    <header className={styles.header}>
      <div className={styles.identity}>
        <span className={styles.emblem} aria-hidden="true"><Compass size={29} strokeWidth={1.7}/></span>
        <div><h1>Koçum</h1><p>{formatDay(today,{weekday:'long',day:'numeric',month:'long'})}</p></div>
      </div>
      <button type="button" className={styles.typeSize} aria-label="Büyük yazı" aria-pressed={largeType}
        title={largeType?'Standart yazı boyutuna dön':'Yazıları büyüt'} onClick={toggleType}>A<span>a</span></button>
      <div className={styles.tabs} role="group" aria-label="Koçluk bölümleri">
        {tabs.filter(tab=>canPlan||tab.id!=='schedule').map(({id,label,short,icon:Icon})=>
          <button type="button" key={id} aria-label={label} aria-pressed={view===id} onClick={()=>changeView(id)}>
            <Icon size={20}/><span>{label}</span><span>{short}</span></button>)}
      </div>
    </header>
    {notice&&<div role="status" className={styles.notice}><CheckCircle2 size={17}/>{notice}<button type="button" aria-label="Bildirimi kapat" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {view==='daily'&&<>
      <CoachDaily plan={plan} rank={yks?state.settings?.target_rank??null:null} courses={courses} allowExam={allowExam}
        remembered={Boolean(remembered)} canRemember={Boolean(key)} apply={apply} reset={reset} canStart={canStart} canPlan={canPlan}
        disabled={busy||starting} skipped={skipped.length} openTimer={openTimer} onSettings={onSettings} onTopic={onTopic}
        onReport={()=>changeView('report')} onStart={block=>void start(block)} onPlan={block=>preview(block,today)}
        skip={block=>setSkipped([...skipped,block.key])} undo={()=>setSkipped([])} weeklySeconds={week.seconds} activeDays={week.activeDays}>
        <div ref={evidence} tabIndex={-1} className={styles.evidence}>
          <CoachEvidence signals={signals} onTopic={onTopic} onExam={onExam} canPlan={canPlan} onPlan={signal=>{
            const addition=additions.find(entry=>entry.block.key===signal.key);
            const review=plan.reviews.find(item=>item.topic.id===signal.topicId);
            const block=addition?.block??signalBlock(signal,20);
            if(completedToday(state,block,today)){
              setNotice('Bugün bu çalışmayı zaten kaydettin. Yeni bir görev eklemedim.');
              workspace.current?.scrollIntoView({block:'start'});
              return;
            }
            const date=review?review.slot?.date:addition?.date??balance.days.find(day=>!day.rest && !day.unknown &&
              !((rest||active)&&day.date===today) && (day.capacity??0)-day.minutes>=block.minutes)?.date;
            if(date)preview(block,date);
            else{
              const existing=blockTask(state,block,today);
              if(existing)onTask(existing.id);
              else{changeView('schedule');setNotice('Önümüzdeki 7 günde uygun bir süre bulamadım. Önce görev yükünü kontrol et.');}
            }
          }}/>
        </div>
      </CoachDaily>
      {balance.suggestions.length>0&&<button className={styles.more} onClick={()=>changeView('schedule')}>
        <CalendarDays size={18}/>Haftanı dengele · {balance.suggestions.length} öneri <ChevronRight size={16}/></button>}
    </>}
    {view==='schedule'&&canPlan&&<>
      <CoachBalance state={state} today={today} plan={plan} command={command} busy={busy} onTask={onTask}/>
      <section className={styles.list} aria-label="Haftalık çalışma önerileri">
        <header className={styles.line}>
          <div className={styles.sectionHead}><BookOpenCheck size={19}/><h2>Uygun günlere öneriler</h2></div>
          <button className={styles.link} onClick={onSettings}>Günlük hedeflerim <ArrowUpRight size={16}/></button>
        </header>
        <p>{additions.length?'Hedefine sığan çalışmaları seçip planına ekleyebilirsin.':
          'Görevlerine ve süre hedeflerine göre bu hafta için ek bir önerim yok.'}</p>
        {additions.map(({block,date})=><div className={styles.suggestion} key={block.key}>
          <div className={styles.date}><strong>{Number(date.slice(-2))}</strong>{formatDay(date,{month:'short'})}</div>
          <div><small>{formatDay(date,{weekday:'long'})} · {block.minutes} dk</small><h3>{block.title}</h3><p>{block.reason}</p></div>
          <button className={styles.secondary} onClick={()=>preview(block,date)}><CalendarPlus size={16}/>Planla</button>
        </div>)}
      </section>
    </>}
    {view==='report'&&<CoachWeek report={week} onDay={week.enabled.statistics?onDay:undefined}/>}
    {view==='ask'&&<section className={styles.ask} aria-label="Koça sor">
      <div className={styles.scene}>
        <div className={styles.kicker}><MessageCircle size={20}/>Koça sor</div>
        <h2>Bugün neye ihtiyacın var?</h2>
        <p>Vaktini, çalışmak istediğin dersi ya da nasıl hissettiğini yaz.</p>
        <CoachOrbit/>
      </div>
      <div className={styles.conversation}>
        <form onSubmit={event=>{event.preventDefault();if(question.trim())ask(question);}}>
          <input aria-label="Koçuna sor" type="text" autoComplete="off" maxLength={240} required value={question}
            onChange={e=>setQuestion(e.target.value)} placeholder="40 dakikam var…"/>
          <button type="submit" className={styles.primary} disabled={!question.trim()} aria-label="Yanıtla"><Send size={18}/></button>
        </form>
        <div role="status" ref={reply} className={styles.response}>{answer&&<>
          <div className={styles.question}>{asked}</div>
          <div className={styles.reply}>
            <span className={styles.emblem}><Compass size={20}/></span>
            <div><strong>Koçum</strong><p>{answer.message}</p>
              {answer.change?<button className={styles.primary} onClick={()=>apply(answer.change!,answer.change!.minutes,undefined,plan.course?.id)}>{answer.change.minutes} dakikalık planı uygula<ArrowRight size={16}/></button>:
                <button className={styles.secondary} onClick={()=>changeView(answer.view)}>{({daily:'Planıma dön',report:'Haftamı incele',priorities:'Önceliklerime bak',schedule:'7 günlük planı incele'})[answer.view]}
                  <ArrowRight size={15}/></button>}
            </div>
          </div>
        </>}</div>
        <h3>{answer?'Başka bir soru seç':'Sık sorulanlar'}</h3>
        <div className={styles.prompts}>{questions.map(({label,icon:Icon})=><button key={label} type="button" aria-pressed={asked===label}
          onClick={()=>ask(label)}><Icon size={22}/><span>{label}</span><ArrowUpRight size={15}/></button>)}</div>
        <p className={styles.privacy}><ShieldCheck size={16}/>Hızlı yanıtlar bu cihazda hazırlanır. Yazdıkların kaydedilmez ve yapay zekâya gönderilmez.</p>
      </div>
    </section>}
    {(view==='report'||view==='ask')&&<section className={styles.ai}>
      <span><Sparkles size={23}/></span><div><h2>Yapay zekâ raporu</h2>
        <p>{coachFocusLabels[focus]}</p>
        <small>Raporu oluşturduğunda aylık hakkından bir kullanım düşer.</small></div>
      <button className={styles.secondary} onClick={()=>onAnalysis(focus)}>Rapor ayarlarını aç <ChevronRight size={16}/></button>
    </section>}
    {draft&&canPlan&&<Modal title="Öneriyi göreve dönüştür" onClose={()=>setDraft(null)}>
      {alreadyDone?<p role="status">Bu çalışmayı bugün tamamladın. Önerilerini yeniden inceleyebilirsin.</p>:
        duplicate?<div className={styles.list}><p>Bu çalışma için açık bir görev var.</p>
        <button className="button secondary" onClick={()=>onTask(duplicate.id)}>Görevi aç</button></div>:
        <TaskForm state={state} task={null} date={draft.date} today={today} initial={draft.initial} busy={busy}
          linkedTopic={state.topics.find(t=>t.id===draft.block.topicId)} onClose={()=>setDraft(null)}
          onSave={async(input,plan_date)=>{
            if(await command('task.create',{...input,plan_date})){
              setDraft(null);
              setNotice(formatDay(plan_date)+' için görev kaydedildi.');
              requestAnimationFrame(()=>workspace.current?.scrollIntoView({block:'start'}));
            }
          }}/>}
    </Modal>}
  </div>;
}
