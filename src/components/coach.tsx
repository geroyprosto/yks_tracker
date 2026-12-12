'use client';

import {useMemo, useRef, useState} from 'react';
import {ArrowRight, CalendarDays, CalendarPlus, ChartNoAxesColumn, ChevronRight, Compass,
  MessageCircle, Play, RefreshCw, Send, SlidersHorizontal, Sparkles, Target} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {duration, formatDay, type CommandFn} from '@/lib/ui';
import {answerCoach} from '@/lib/coach-answers';
import {coachEvidence} from '@/lib/coach-evidence';
import {coachFocusLabels, type CoachFocus} from '@/lib/coach-focus';
import {blockFields, blockTask, coachPlan, completedToday, defaults, focusCourses, intentions, parsePreferences, rhythms, signalBlock, weeklyAdditions,
  type CheckIn, type CoachBlock, type CoachPlan, type Preferences} from '@/lib/coach-plan';
import {coachWeek} from '@/lib/coach-week';
import {useCoachMedicine} from './use-coach-medicine';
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
  {id:'daily',label:'Bugünkü planım',icon:Compass},
  {id:'schedule',label:'7 günlük plan',icon:CalendarDays},
  {id:'report',label:'Haftalık özet',icon:ChartNoAxesColumn},
  {id:'ask',label:'Koça sor',icon:MessageCircle},
] as const;
type View=typeof tabs[number]['id'];

function CheckInForm({courses,plan,allowExam,remembered,canRemember,apply,reset}:{
  courses:ReturnType<typeof focusCourses>; plan:CoachPlan; allowExam:boolean; remembered:boolean; canRemember:boolean;
  apply:(preferences:Preferences,minutes:number,remember:boolean,courseId?:string)=>void; reset:()=>void;
}){
  const [minutes,setMinutes]=useState(String(plan.available||30));
  const [courseId,setCourseId]=useState(plan.course?.id??'');
  const [rhythm,setRhythm]=useState(plan.rhythm);
  const [focus,setFocus]=useState(plan.focus);
  const [remember,setRemember]=useState(remembered);
  return <form className={'card '+styles.form} onSubmit={event=>{
    event.preventDefault();
    apply({rhythm,focus},Number(minutes),remember,courseId||undefined);
  }}>
    <h2><SlidersHorizontal size={17}/>Planı kendine uyarla</h2>
    <label className={styles.line}>Şu andan itibaren
      <span><input type="number" aria-label="Ayırabileceğim dakika" min="1" max="360" required value={minutes}
        onChange={e=>setMinutes(e.target.value)}/> dk</span>
    </label>
    <div className={styles.choices} role="group" aria-label="Hızlı süre seçimi">
      {[15,30,45,60].map(n=><button type="button" key={n} aria-pressed={minutes===String(n)}
        onClick={()=>setMinutes(String(n))}>{n} dk</button>)}
    </div>
    <div className={styles.line}><span>Tempon</span><small>En fazla {rhythm==='light'?15:rhythm==='deep'?50:plan.typical?.minutes??30} dk / oturum</small></div>
    <div className={styles.choices} role="group" aria-label="Tempo">
      {(Object.keys(rhythms) as Preferences['rhythm'][]).map(key=><button type="button" key={key}
        aria-pressed={rhythm===key} onClick={()=>setRhythm(key)}>{rhythms[key]}</button>)}
    </div>
    <label className={styles.line}>Önceliğin
      <select value={focus} onChange={e=>setFocus(e.target.value as Preferences['focus'])}>
        {(Object.keys(intentions) as Preferences['focus'][]).filter(key=>allowExam||key!=='exam').map(key=>
          <option value={key} key={key}>{intentions[key]}</option>)}
      </select>
    </label>
    {courses.length>0&&<label className={styles.line}>Bugünkü ders
      <select value={courseId} onChange={e=>setCourseId(e.target.value)}>
        <option value="">Tüm dersler</option>
        {courses.map(c=><option value={c.id} key={c.id}>{[c.exam,c.name].filter(Boolean).join(' · ')}</option>)}
      </select>
    </label>}
    {canRemember&&<label className={styles.remember}><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
      Tempo ve önceliğimi bu cihazda hatırla</label>}
    <button type="submit" className="button primary">Planı güncelle <ArrowRight size={16}/></button>
    {(remembered||plan.checkIn)&&<button type="button" className="text-button" onClick={reset}>Tercihleri sıfırla</button>}
  </form>;
}

export function Coach({state,today,owner,check,saveCheck,command,busy,openTimer,onSettings,onTask,onTopic,onExam,onDay,onAnalysis}:Props){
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
  const {blocks,active,rest,available,daysLeft}=plan;
  const {balance,remainingMinutes:remaining}=plan;
  const additions=useMemo(()=>weeklyAdditions(state,today,plan,balance.days,signals),[state,today,plan,balance,signals]);
  const week=useMemo(()=>coachWeek(state,today,now),[state,today,now]);
  const first=blocks[0];
  const answer=asked?answerCoach(asked,plan,week,signals,balance.suggestions.length):null;
  const changeView=(next:View|'priorities')=>{
    setView(next==='priorities'?'daily':next);
    setNotice('');
    requestAnimationFrame(()=>{
      const panel=next==='priorities'?evidence.current:workspace.current;
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView({block:'start'});
    });
  };
  const apply=(prefs:Preferences,minutes:number,remember?:boolean,courseId?:string)=>{
    const {rhythm,focus}=prefs;
    saveCheck({day:today,minutes,baseline:plan.done,rhythm,focus,courseId});
    setSkipped([]);
    changeView('daily');
    setNotice('Planın '+minutes+' net dakikaya göre güncellendi. Görevlerin değişmedi.');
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
  const actions=(block:CoachBlock)=><div className={styles.actions}>
    {canStart&&<button className="button primary" disabled={busy||starting} onClick={()=>void start(block)}>
      <Play size={15}/>{block.minutes} dk başla</button>}
    {canPlan&&<button className="button secondary" onClick={()=>preview(block,today)}>
      {block.task?'Görevi aç':'Göreve dönüştür'}<ChevronRight size={15}/></button>}
    {block.topicId&&!block.task&&<button className="text-button" onClick={()=>onTopic(block.topicId!)}>Konuyu aç</button>}
  </div>;
  const reply=useRef<HTMLDivElement>(null);
  const ask=(text:string)=>{
    setAsked(text.trim());setQuestion('');
    requestAnimationFrame(()=>reply.current?.scrollIntoView({block:'nearest'}));
  };
  const questions=['Bugün ne çalışayım?','20 dakikam var','Yorgunum, nasıl başlayayım?',
    ...(canPlan?['Yetişmeyen görevlerim var']:[]),...(allowExam?['Denemelerim nasıl?']:[]),'Bu hafta nasıl ilerledim?'];
  const focus=view==='report'?'progress':answer?.focus??'priorities';
  const total=blocks.reduce((sum,item)=>sum+item.minutes,0);
  return <div className={styles.workspace} ref={workspace} tabIndex={-1}>
    <div className={styles.tabs} role="group" aria-label="Koçluk bölümleri">
      {tabs.filter(tab=>canPlan||tab.id!=='schedule').map(({id,label,icon:Icon})=>
        <button type="button" key={id} aria-pressed={view===id} onClick={()=>changeView(id)}><Icon size={17}/>{label}</button>)}
    </div>
    {notice&&<p role="status" className={styles.notice}>{notice}</p>}
    {view==='daily'&&<>
      <div className={styles.daily}>
        <section className={'card '+styles.hero} aria-label="Sıradaki çalışma">
          <header className={styles.line}><p className="eyebrow">{rest?'DİNLENME GÜNÜ':active?'AÇIK OTURUM':'ŞİMDİ'}</p>
            <span>{formatDay(today,{weekday:'long',day:'numeric',month:'long'})}</span></header>
          {active?<><h2>{active.title}</h2><p>{active.status==='paused'?'Sayacın duraklatıldı.':'Sayacın çalışıyor.'} Oturumu kaydettiğinde önerilerin yenilenecek.</p>
            <button className="button primary" onClick={openTimer}>Sayaca dön <ArrowRight size={16}/></button></>
          :rest?<><h2>Bugünü dinlenmeye ayırdın.</h2><p>Bugün için yeni çalışma önermiyorum. Hazır olduğunda haftanı gözden geçirebilirsin.</p>
            <button className="button secondary" onClick={()=>changeView('report')}>Haftama göz at</button></>
          :first?<><div className={styles.title}><h2>{first.title}</h2><span>{first.minutes} dk</span></div>
            <p>{first.reason}</p>
            <ol className={styles.steps}>{first.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
            {actions(first)}
            <div className={styles.line}>
              <small>{total} dk öneri · {available} dk uygun süre</small>
              <button type="button" className="text-button" onClick={()=>setSkipped([...skipped,first.key])}>
                <RefreshCw size={14}/>Başka öneri</button>
            </div></>
          :<><h2>{!available?(plan.checkIn?'Ayırdığın süre tamamlandı.':plan.target?'Günlük süre hedefine ulaştın.':'Bugün için süre hedefin yok.'):'Şu an için başka önerim yok.'}</h2>
            <p>{skipped.length?'Atladığın önerileri geri alabilir veya önceliğini değiştirebilirsin.':'Ara verebilir, haftanı inceleyebilir veya ayırabileceğin süreyi değiştirebilirsin.'}</p>
            <button className="button secondary" onClick={()=>changeView('report')}>Haftamı değerlendir</button></>}
          {skipped.length>0&&<button className="text-button" onClick={()=>setSkipped([])}>Atladıklarımı geri getir ({skipped.length})</button>}
        </section>
        {!rest&&!active?<CheckInForm key={JSON.stringify([plan.checkIn,remembered,plan.available,allowExam])}
          courses={courses} plan={plan} canRemember={Boolean(key)} remembered={Boolean(remembered)} apply={apply} reset={reset} allowExam={allowExam}/>
          :<CoachWeekShortcut seconds={week.seconds} activeDays={week.activeDays} onOpen={()=>changeView('report')}/>}
      </div>
      {(rest||active)&&remembered&&<button type="button" className="text-button" onClick={reset}>Tercihleri sıfırla</button>}
      <div className={styles.goals}>
        <Target size={19}/><div><strong>{plan.done?duration(plan.done)+' çalıştın':'Bugün'}{plan.target?' · '+duration(plan.target*60)+' hedef':''}
          {yks&&state.settings?.target_rank?' · İlk '+state.settings.target_rank.toLocaleString('tr-TR'):''}
          {daysLeft!==null&&daysLeft>=0?' · Planladığın sınava '+daysLeft+' gün':''}</strong>
          <p>{plan.checkIn?'Kalan süreye yeni kayıtların yansır. ':''}
          {plan.rhythm==='normal'&&plan.typical?'Son 28 günde '+plan.typical.count+' oturumun ortanca süresine göre en fazla '+plan.limit+' dakikalık çalışmalar öneriyorum.':
            'Çalışma aralarındaki molalar net süreye dahil değil.'}</p></div>
        <button className="text-button" onClick={onSettings}>Hedeflerim <ChevronRight size={15}/></button>
      </div>
      {blocks.length>1&&<section className={'card '+styles.list} aria-label="Sonraki adımlar">
        <h2>Ardından</h2><p>Kısa bir moladan sonra devam edebilirsin. Yeni kayıtların geldikçe sıra değişebilir.</p>
        {blocks.slice(1).map((block,i)=><details key={block.key}>
          <summary><span>{i+2}</span><strong>{block.title}</strong><small>{block.minutes} dk</small><ChevronRight size={16}/></summary>
          <p>{block.reason} {block.steps[0]}</p>{actions(block)}
        </details>)}
      </section>}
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
      {balance.suggestions.length>0&&<button className={styles.more} onClick={()=>changeView('schedule')}>
        <CalendarDays size={18}/>Görevlerini dengelemek için {balance.suggestions.length} öneri var <ChevronRight size={16}/></button>}
    </>}
    {view==='schedule'&&canPlan&&<>
      <CoachBalance state={state} today={today} remainingMinutes={remaining} command={command} busy={busy} onTask={onTask}/>
      <section className={'card '+styles.list} aria-label="Haftalık çalışma önerileri">
        <h2>Uygun günlere öneriler</h2>
        <p>{additions.length?'Günlük hedefine sığan tekrar ve alıştırmalar. İstediğini düzenleyip kaydedebilirsin.':
          'Mevcut görevlerin ve süre hedeflerine göre bu hafta için ek bir önerim yok.'}</p>
        {additions.map(({block,date})=><div className={styles.suggestion} key={block.key}>
          <div><small>{formatDay(date)} · {block.minutes} dk</small><h3>{block.title}</h3><p>{block.reason}</p></div>
          <button className="button secondary" onClick={()=>preview(block,date)}><CalendarPlus size={16}/>Planla</button>
        </div>)}
        <button className="text-button" onClick={onSettings}>Günlük hedeflerimi düzenle <ChevronRight size={15}/></button>
      </section>
    </>}
    {view==='report'&&<CoachWeek report={week} onDay={week.enabled.statistics?onDay:undefined}/>}
    {view==='ask'&&<section className={'card '+styles.ask} aria-label="Koça sor">
      <h2>Nasıl yardımcı olayım?</h2>
      <p>Hızlı yanıtları çalışma kayıtlarından bu cihazda hazırlıyorum. Yazdıklarını kaydetmiyorum ve yapay zekâya göndermiyorum.</p>
      <div className={styles.prompts}>{questions.map(label=><button key={label} type="button" aria-pressed={asked===label}
        onClick={()=>{ask(label);}}>{label}</button>)}</div>
      <form onSubmit={event=>{event.preventDefault();if(question.trim()){ask(question);}}}>
        <input aria-label="Koçuna sor" type="text" autoComplete="off" maxLength={240} required value={question} onChange={e=>setQuestion(e.target.value)}
          placeholder="Örneğin 40 dakikam var"/>
        <button type="submit" className="button primary" disabled={!question.trim()} aria-label="Yanıtla"><Send size={17}/></button>
      </form>
      <div role="status" ref={reply} className={styles.response}>{answer&&<div className={styles.reply}>
        <strong>{asked}</strong><p>{answer.message}</p>
        {answer.change?<button className="button secondary" onClick={()=>apply(answer.change!,answer.change!.minutes,undefined,plan.course?.id)}>{answer.change.minutes} dakikalık planı uygula</button>:
          <button className="button secondary" onClick={()=>changeView(answer.view)}>{({daily:'Planıma dön',report:'Haftamı incele',priorities:'Önceliklerime bak',schedule:'7 günlük planı incele'})[answer.view]}
          <ArrowRight size={15}/></button>}
      </div>}</div>
    </section>}
    {(view==='report'||view==='ask')&&<section className={styles.ai}>
      <Sparkles size={20}/><div><h2>Yapay zekâ ile daha ayrıntılı incele</h2>
        <p>{coachFocusLabels[focus]}</p>
        <small>Analiz ekranında dönemi ve soruyu seçebilirsin. Rapor oluşturduğunda aylık hakkından kullanılır.</small></div>
      <button className="button secondary" onClick={()=>onAnalysis(focus)}>Rapor ayarlarını aç <ChevronRight size={16}/></button>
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

function CoachWeekShortcut({seconds,activeDays,onOpen}:{seconds:number;activeDays:number;onOpen:()=>void}){
  return <section className={'card '+styles.form}><h2><CalendarDays size={17}/>Son 7 gün</h2>
    <p>{activeDays?activeDays+' gün · '+duration(seconds)+' çalışma':'Henüz çalışma süresi kaydı yok.'}</p>
    <button className="text-button" onClick={onOpen}>Haftalık özeti aç <ArrowRight size={15}/></button></section>;
}
