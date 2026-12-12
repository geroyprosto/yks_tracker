'use client';

import {useId,useRef,useState,type ReactNode} from 'react';
import {ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Check, ChevronDown, ChevronRight,
  CircleCheck, CircleDot, Clock3, Coffee, Flag, Info, Lightbulb, ListChecks, MoonStar, Play, Plus, RefreshCw, RotateCcw,
  SlidersHorizontal, Sparkles, Target, Timer, Trophy} from 'lucide-react';
import {timeProgress} from '@/lib/progress';
import {duration} from '@/lib/ui';
import {intentions,rhythms,type CoachBlock,type CoachPlan,type focusCourses,type Preferences} from '@/lib/coach-plan';
import {CoachOrbit} from './coach-orbit';
import styles from './coach.module.css';

type EditorProps={
  courses:ReturnType<typeof focusCourses>; plan:CoachPlan; allowExam:boolean; remembered:boolean; canRemember:boolean;
  apply:(preferences:Preferences,minutes:number,remember:boolean,courseId?:string)=>void; reset:()=>void;
};

function PlanEditor({courses,plan,allowExam,remembered,canRemember,apply,reset}:EditorProps){
  const [minutes,setMinutes]=useState(String(plan.available||30));
  const [courseId,setCourseId]=useState(plan.course?.id??'');
  const [rhythm,setRhythm]=useState(plan.rhythm);
  const [focus,setFocus]=useState(plan.focus);
  const [remember,setRemember]=useState(remembered);
  const ceiling=rhythm==='light'?15:rhythm==='deep'?50:plan.typical?.minutes??30;
  const id=useId();
  const summaryId=useId();
  const course=courses.find(item=>item.id===courseId);
  return <form className={styles.form} tabIndex={-1} aria-label="Planı düzenle" onSubmit={event=>{
    event.preventDefault();
    apply({rhythm,focus},Number(minutes),remember,courseId||undefined);
  }}>
    <header className={styles.sectionHead}><h2>Planı düzenle</h2></header>
    <div className={styles.control}>
      <label className={styles.line}>Çalışma süren
        <span className={styles.timeInput}><input type="number" inputMode="numeric" aria-label="Ayırabileceğim dakika"
          min="1" max="360" required value={minutes} onChange={e=>setMinutes(e.target.value)}/> dk</span>
      </label>
      <div className={styles.choices} role="group" aria-label="Hızlı süre seçimi">
        {[15,30,45,60].map(n=><button type="button" key={n} aria-pressed={minutes===String(n)}
          onClick={()=>setMinutes(String(n))}>{n} dk</button>)}
      </div>
    </div>
    <div className={styles.control}>
      <div className={styles.line}><span>Tempo</span><small id={id}>En fazla {ceiling} dk</small></div>
      <div className={styles.choices} role="group" aria-label="Tempo" aria-describedby={id}>
        {(Object.keys(rhythms) as Preferences['rhythm'][]).map((key,i)=><button type="button" key={key}
          data-rhythm={key} aria-pressed={rhythm===key} onClick={()=>setRhythm(key)}>
          <span className={styles.bars} aria-hidden="true">{[0,1,2].map(n=><i key={n} data-on={n<=i}/>)}</span>
          {rhythms[key]}</button>)}
      </div>
    </div>
    <details className={styles.preferences}>
      <summary aria-label="Plan tercihleri" aria-describedby={summaryId}>
        <SlidersHorizontal size={17}/><span id={summaryId}>{intentions[focus]}{courses.length>0&&' · '+(course?.name??'Tüm dersler')}</span><ChevronDown size={17}/>
      </summary>
      <div className={styles.selects}>
        <label>Önceliğin<span><Flag size={15}/>
          <select value={focus} onChange={e=>setFocus(e.target.value as Preferences['focus'])}>
            {(Object.keys(intentions) as Preferences['focus'][]).filter(key=>allowExam||key!=='exam').map(key=>
              <option value={key} key={key}>{intentions[key]}</option>)}
          </select><ChevronDown size={16}/></span>
        </label>
        {courses.length>0&&<label>Bugünkü ders<span><BookOpen size={15}/>
          <select value={courseId} onChange={e=>setCourseId(e.target.value)}>
            <option value="">Tüm dersler</option>
            {courses.map(c=><option value={c.id} key={c.id}>{[c.exam,c.name].filter(Boolean).join(' · ')}</option>)}
          </select><ChevronDown size={16}/></span>
        </label>}
      </div>
      {canRemember&&<label className={styles.remember}>
        <input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
        <span aria-hidden="true"><Check size={13} strokeWidth={3}/></span>Tempo ve önceliğimi bu cihazda hatırla</label>}
      <div className={styles.hint}><Info size={16}/><span>
        {rhythm==='normal'&&plan.typical?'Son 28 gündeki '+plan.typical.count+' oturumuna göre normal tempon '+ceiling+' dk.':
          'Molalar çalışma sürene dahil değil.'}
      </span></div>
    </details>
    <div className={styles.update}>
      <button type="submit" className={styles.primary}>Planı güncelle <ArrowRight size={17}/></button>
      {(remembered||plan.checkIn)&&<button type="button" aria-label="Tercihleri sıfırla" title="Tercihleri sıfırla"
        className={styles.square} onClick={reset}><RotateCcw size={16}/></button>}
    </div>
  </form>;
}

function Goals({plan,rank,onSettings}:{plan:CoachPlan;rank:number|null;onSettings:()=>void}){
  const {done,target,daysLeft}=plan;
  const progress=timeProgress(done,target??0);
  const percent=progress===null?null:progress>=100?100:Math.min(99,Math.round(progress));
  const goal=target?duration(target*60).replace(/ sa 0 dk$/, ' sa'):'';
  const days=daysLeft!==null&&daysLeft>=0?daysLeft:null;
  return <section className={styles.goals} aria-label="Günlük hedef">
    <header className={styles.goalHeading}>
      <h2>{plan.rest?'Dinlenme günü':'Günlük hedef'}</h2>
      {goal&&!plan.rest&&<span>{goal}</span>}
      <button className={styles.square} onClick={onSettings} aria-label="Hedeflerim" title="Hedeflerimi düzenle"><ArrowUpRight size={19}/></button>
    </header>
    <div className={styles.goalBody}>
      <div className={styles.ring}>
        <svg viewBox="0 0 84 84" aria-hidden="true">
          <circle cx="42" cy="42" r="36" fill="none" stroke="var(--coach-track)" strokeWidth="8"/>
          {percent!==null&&percent>0&&<circle cx="42" cy="42" r="36" pathLength="100" fill="none" stroke="var(--coach-accent)"
            strokeWidth="8" strokeLinecap="round" strokeDasharray={percent+' 100'} transform="rotate(-90 42 42)"/>}
        </svg>
        <strong>{percent===null?<Target size={22}/>:percent===100?<CircleCheck size={26}/>:'%'+percent}</strong>
      </div>
      <div className={styles.metric}>
        <strong>{duration(done).replace(/ sa 0 dk$/, ' sa')}</strong>
        <span>{plan.rest?'Bugün kendine zaman ayır.':!target?'Süre hedefini belirle':percent===100?'Hedef tamamlandı':duration((plan.left??0)*60)+' kaldı'}</span>
      </div>
    </div>
    {(days!==null||rank)&&<div className={styles.goalMeta}>
      {days!==null&&<span title="Planladığın sınav tarihi"><CalendarDays size={15}/>{days===0?'Sınav günü':days+' gün kaldı'}</span>}
      {rank&&<span className={styles.rank} title="Hedef sıralaman"><Trophy size={15}/>İlk {rank.toLocaleString('tr-TR')}</span>}
    </div>}
  </section>;
}

type DailyProps=EditorProps & {
  rank:number|null; canStart:boolean; canPlan:boolean; disabled:boolean; skipped:number;
  openTimer:()=>void; onSettings:()=>void; onTopic:(id:string)=>void; onReport:()=>void;
  onStart:(block:CoachBlock)=>void; onPlan:(block:CoachBlock)=>void; skip:(block:CoachBlock)=>void; undo:()=>void;
  weeklySeconds:number; activeDays:number; children:ReactNode;
};

// A task may include its own total (e.g. 165 dk). Show only the session time
// in the queue and keep the complete title in the details and timer payload.
function sessionTitle(block:CoachBlock){
  return block.title.replace(/\s*·\s*\d+\s*dk\.?\s*$/i,'').trim()||block.title;
}

function blockLabel(block:CoachBlock) {
  if(block.task){
    const title=sessionTitle(block);
    const parts=title!==block.title&&title.match(/^(.+?)\s+\|\s+(.+)$/);
    if(parts){
      const [,main,detail]=parts;
      return /^(DÜŞÜK|ORTA|YÜKSEK)$/.test(main)?{title:detail}:{title:main,detail};
    }
    return {title};
  }
  const suffix=' · '+block.type;
  const title=block.title.endsWith(suffix)?block.title.slice(0,-suffix.length):block.title;
  return {title:block.exam && title.startsWith(block.exam+' · ')?title.slice(block.exam.length+3):title};
}

function queueLabel(block:CoachBlock){
  const {title}=blockLabel(block);
  return block.exam && block.subject===title?block.exam+' '+title:title;
}

function Brief({block,canPlan,onPlan,onTopic,edit}:Pick<DailyProps,'canPlan'|'onPlan'|'onTopic'>&{
  block:CoachBlock; edit:()=>void;
}){
  const [open,setOpen]=useState(false);
  const id=useId();
  return <div className={styles.brief}>
    <div className={styles.tools}>
      <button type="button" className={styles.link} aria-expanded={open} aria-controls={id} aria-label="Çalışma adımları"
        onClick={()=>setOpen(!open)}><ListChecks size={19}/>Adımlar <ChevronDown size={16}/></button>
      {canPlan&&<button type="button" className={styles.link} onClick={()=>onPlan(block)}
        aria-label={block.task?'Görevi aç':'Göreve dönüştür'} title={block.task?'Görevi aç':'Göreve dönüştür'}>
        {block.task?<BookOpen size={17}/>:<Plus size={19}/>}<span>{block.task?'Görevi aç':<>Görev<span>e dönüştür</span></>}</span></button>}
      {block.topicId&&!block.task&&<button type="button" className={styles.link+' '+styles.topicLink} onClick={()=>onTopic(block.topicId!)}
        aria-label="Konuyu aç" title="Konuyu aç"><BookOpen size={17}/><span>Konuyu aç</span></button>}
      <button type="button" className={styles.jump} aria-label="Planı düzenle" title="Planı düzenle" onClick={edit}>
        <SlidersHorizontal size={18}/></button>
    </div>
    <div id={id} hidden={!open} className={styles.instructions}>
      {block.task&&blockLabel(block).title!==block.title&&<strong>{block.title}</strong>}
      <ol className={styles.steps}>
        {block.steps.map((step,i)=><li key={i}><span aria-hidden="true">{i+1}</span>{step}</li>)}
      </ol>
      <p className={styles.reason}><Lightbulb size={18}/>{block.reason}</p>
    </div>
  </div>;
}

export function CoachDaily(props:DailyProps){
  const {plan,canStart,canPlan,disabled,skipped,onSettings,onStart,onPlan,onReport,onTopic,openTimer,undo,skip}=props;
  const {active,rest,available,blocks}=plan;
  const [choice,setChoice]=useState<{key:string; check:CoachPlan['checkIn']}|null>(null);
  const selected=blocks.find(b=>choice?.check===plan.checkIn&&b.key===choice.key)??blocks[0];
  const scene=useRef<HTMLDivElement>(null);
  const total=blocks.reduce((sum,block)=>sum+block.minutes,0);
  const finished=!available && (plan.checkIn || plan.target);
  const editor=useRef<HTMLDivElement>(null);
  const Icon=active?Timer:rest?MoonStar:selected?Sparkles:finished?CircleCheck:Coffee;
  const label=selected&&blockLabel(selected);
  const title=active?active.title:rest?'Bugün dinlenme günü':label?label.title:
    finished?plan.checkIn?'Ayırdığın süre tamamlandı':'Günlük hedefine ulaştın':!available?'Süre hedefin yok':'Şimdilik bu kadar';
  const course=selected?[selected.exam,selected.subject].filter(part=>part&&!title.includes(part)).join(' '):'';
  const labels=blocks.map(queueLabel);
  const repeated=(title:string)=>labels.indexOf(title)!==labels.lastIndexOf(title);
  const choose=(block:CoachBlock)=>{
    setChoice({key:block.key,check:plan.checkIn});
    // Keep the start control in view when choosing a later item on a phone.
    requestAnimationFrame(()=>{
      const action=scene.current?.querySelector('button');
      if(action&&action.getBoundingClientRect().top<75)scene.current?.scrollIntoView({block:'center'});
    });
  };
  return <div className={styles.daily} data-compact={!active&&!rest&&blocks.length<2}>
    <div className={styles.mainColumn}>
      <section className={styles.session} aria-label="Sıradaki çalışma">
        <div ref={scene} className={styles.scene} data-long={title.length>27} data-medium={title.length>14}>
          <div className={styles.kicker}><Icon size={19} aria-hidden="true"/>
            {active?'Açık oturum':rest?'Dinlenme':selected?'Sıradaki çalışma':finished?'Tamamlandı':'Bugünkü planım'}</div>
          <h2 aria-live="polite" aria-atomic="true"><span key={selected?.key}>{title}</span></h2>
          {selected?<div className={styles.metadata}>
            {!canStart&&<span><Clock3 size={18}/>{selected.minutes} dk</span>}
            {course&&!label.detail&&<span>{course}</span>}
            <span className={styles.kind}>{label.detail||selected.type}</span>
          </div>:<p>{active?active.status==='paused'?'Hazır olduğunda devam edebilirsin.':'Sayacın çalışıyor.':
            rest?'Planın dinlenme için boş.' :
            skipped?'Önerilerini geri alabilir veya planını değiştirebilirsin.':
            'Hazırsan haftana göz at.'}</p>}
          <div className={styles.sceneActions}>
            {active?<button className={styles.primary} onClick={openTimer}><Timer size={17}/>Sayaca dön</button>:
              selected?<>{canStart&&<button type="button" className={styles.primary} aria-label={selected.minutes+' dk başla'}
                disabled={disabled} onClick={()=>onStart(selected)}>
                <Play size={18} fill="currentColor"/>{selected.minutes} dk <span className={styles.start}>Başla</span>
              </button>}
                <button className={styles.alternate} onClick={()=>{setChoice(null);skip(selected);}}><RefreshCw size={18}/>Başka öneri</button></>:
                <button className={styles.primary} onClick={onReport}>Haftama göz at<ArrowRight size={16}/></button>}
          </div>
          <CoachOrbit/>
        </div>
        {skipped>0&&<button className={styles.undo} onClick={()=>{setChoice(null);undo();}}><RotateCcw size={15}/>Atladıklarımı geri getir ({skipped})</button>}
        {selected&&<Brief key={selected.key} block={selected} canPlan={canPlan} onPlan={onPlan} onTopic={onTopic} edit={()=>{
          editor.current?.scrollIntoView({block:'center'});
          editor.current?.querySelector('form')?.focus({preventScroll:true});
        }}/>}
      </section>
      {blocks.length>1&&<section className={styles.next} aria-label="Sonraki adımlar">
        <header className={styles.line}>
          <h2>Bugünün akışı</h2>
          <span><Clock3 size={16}/>{total} dk{available>total&&<small> · {available-total} dk boş</small>}</span>
        </header>
        <ol className={styles.queue}>
          {blocks.map((block,i)=><li key={block.key}>
            <button type="button" aria-pressed={block===selected} title={block.title} onClick={()=>choose(block)}>
              <span className={styles.index} aria-hidden="true">{block===selected?<CircleDot size={20}/>:i+1}</span>
              <strong>{repeated(labels[i])?sessionTitle(block):labels[i]}</strong>
              <span className={styles.length}>{block.minutes} dk</span>
            </button>
          </li>)}
        </ol>
      </section>}
    </div>
    <aside className={styles.rail} aria-label="Plan ve hedefler">
      <Goals plan={plan} rank={props.rank} onSettings={onSettings}/>
      {!rest&&!active?<div ref={editor} className={styles.editor}>
        <PlanEditor key={JSON.stringify([plan.checkIn,props.remembered,available,props.allowExam])} {...props}/>
      </div>:<section className={styles.shortcut}>
        <h2>Son 7 gün</h2>
        <p>{props.activeDays?props.activeDays+' gün · '+duration(props.weeklySeconds)+' çalışma':'Henüz çalışma süresi kaydı yok.'}</p>
        <button className={styles.link} onClick={onReport}>Haftalık özeti aç <ChevronRight size={16}/></button>
        {props.remembered&&<button className={styles.link} onClick={props.reset}>Tercihleri sıfırla</button>}
      </section>}
    </aside>
    {props.children}
  </div>;
}
