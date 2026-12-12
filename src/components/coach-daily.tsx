'use client';

import {useId,useRef,useState} from 'react';
import {ArrowDown, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Check, ChevronDown, ChevronRight,
  CircleCheck, Clock3, Coffee, Flag, Gauge, Lightbulb, ListChecks, MoonStar, Play, Plus, RefreshCw, RotateCcw,
  SlidersHorizontal, Sparkles, Target, Timer, Trophy} from 'lucide-react';
import {timeProgress} from '@/lib/progress';
import {duration} from '@/lib/ui';
import {intentions,rhythms,type CoachBlock,type CoachPlan,type focusCourses,type Preferences} from '@/lib/coach-plan';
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
  return <form className={styles.form} tabIndex={-1} aria-label="Planı düzenle" onSubmit={event=>{
    event.preventDefault();
    apply({rhythm,focus},Number(minutes),remember,courseId||undefined);
  }}>
    <header className={styles.sectionHead}><SlidersHorizontal size={22}/><h2>Planı düzenle</h2></header>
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
      <div className={styles.line}><span>Tempo</span><small id={id}>En çok {ceiling} dk / oturum</small></div>
      <div className={styles.choices} role="group" aria-label="Tempo" aria-describedby={id}>
        {(Object.keys(rhythms) as Preferences['rhythm'][]).map((key,i)=><button type="button" key={key}
          data-rhythm={key} aria-pressed={rhythm===key} onClick={()=>setRhythm(key)}>
          <span className={styles.bars} aria-hidden="true">{[0,1,2].map(n=><i key={n} data-on={n<=i}/>)}</span>
          {rhythms[key]}</button>)}
      </div>
    </div>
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
  weeklySeconds:number; activeDays:number;
};

// Custom task titles are always shown intact. Only split labels generated by the coach.
function heading(block:CoachBlock) {
  if(block.task)return block.title;
  const suffix=' · '+block.type;
  const title=block.title.endsWith(suffix)?block.title.slice(0,-suffix.length):block.title;
  return block.exam && title.startsWith(block.exam+' · ')?title.slice(block.exam.length+3):title;
}

export function CoachDaily(props:DailyProps){
  const {plan,canStart,canPlan,disabled,skipped,onSettings,onStart,onPlan,onReport,onTopic,openTimer,undo,skip}=props;
  const {active,rest,available,blocks}=plan;
  const first=blocks[0];
  const total=blocks.reduce((sum,block)=>sum+block.minutes,0);
  const finished=!available && (plan.checkIn || plan.target);
  const editor=useRef<HTMLDivElement>(null);
  const Icon=active?Timer:rest?MoonStar:first?Sparkles:finished?CircleCheck:Coffee;
  const title=active?active.title:rest?'Bugün dinlenme günü':first?heading(first):
    finished?plan.checkIn?'Ayırdığın süre tamamlandı':'Günlük hedefine ulaştın':!available?'Süre hedefin yok':'Şimdilik bu kadar';
  const course=first?[first.exam,first.subject!==title&&first.subject].filter(Boolean).join(' '):'';
  const workActions=(block:CoachBlock)=><>
    {canPlan&&<button type="button" className={styles.link} onClick={()=>onPlan(block)}>
      {block.task?<><ListChecks size={17}/>Görevi aç</>:<><Plus size={19}/>Göreve dönüştür</>}</button>}
    {block.topicId&&!block.task&&<button type="button" className={styles.link} onClick={()=>onTopic(block.topicId!)}>
      <BookOpen size={16}/>Konuyu aç</button>}
  </>;
  const play=(block:CoachBlock)=><button type="button" className={styles.primary} aria-label={block.minutes+' dk başla'} disabled={disabled} onClick={()=>onStart(block)}>
    <Play size={18} fill="currentColor"/>{block.minutes} dk <span className={styles.start}>Başla</span></button>;
  return <div className={styles.daily}>
    <div className={styles.mainColumn}>
      <section className={styles.session} aria-label="Sıradaki çalışma">
        <div className={styles.scene} data-long={title.length>27} data-medium={title.length>14}>
          <div className={styles.kicker}><Icon size={19} aria-hidden="true"/>
            {active?'Açık oturum':rest?'Dinlenme':first?'Sıradaki çalışma':finished?'Tamamlandı':'Bugünkü planım'}</div>
          <h2>{title}</h2>
          {first?<div className={styles.metadata}>
            {!canStart&&<span><Clock3 size={18}/>{first.minutes} dk</span>}
            {course&&<span>{course}</span>}
            <span className={styles.kind}>{first.type}</span>
          </div>:<p>{active?active.status==='paused'?'Sayacın duraklatıldı. Hazır olduğunda devam edebilirsin.':'Sayacın çalışıyor. Oturum bittiğinde önerilerin yenilenecek.':
            rest?'Yeni çalışma planlamadım. Hazır olduğunda haftana göz atabilirsin.':
            skipped?'Atladığın önerileri geri alabilir ya da planını değiştirebilirsin.':
            'Haftanı gözden geçirebilir ya da bugüne ayırdığın süreyi değiştirebilirsin.'}</p>}
          <div className={styles.sceneActions}>
            {active?<button className={styles.primary} onClick={openTimer}><Timer size={17}/>Sayaca dön</button>:
              first?<>{canStart&&play(first)}
                <button className={styles.alternate} onClick={()=>skip(first)}><RefreshCw size={18}/>Başka öneri</button></>:
                <button className={styles.primary} onClick={onReport}>Haftama göz at<ArrowRight size={16}/></button>}
          </div>
        </div>
        {skipped>0&&<button className={styles.undo} onClick={undo}><RotateCcw size={15}/>Atladıklarımı geri getir ({skipped})</button>}
        {first&&<div className={styles.brief}>
          <div className={styles.line}>
            <h3>Çalışma adımları</h3>
            <button className={styles.jump} onClick={()=>{
              editor.current?.scrollIntoView({block:'center'});
              editor.current?.querySelector('form')?.focus({preventScroll:true});
            }}>Planı düzenle <ArrowDown size={16}/></button>
          </div>
          <ol className={styles.steps}>
            {first.steps.map((step,i)=><li key={i}><span aria-hidden="true">{i+1}</span>{step}</li>)}
          </ol>
          <div className={styles.reason}><Lightbulb size={21}/><div><strong>Neden bu çalışma?</strong><p>{first.reason}</p></div></div>
          {(canPlan||first.topicId)&&<div className={styles.tools}>{workActions(first)}</div>}
        </div>}
      </section>
      {first&&<section className={styles.next} aria-label="Sonraki adımlar">
        <header className={styles.line}><h2>Bugünün akışı</h2><span>{total} dk <small>/ {available} dk</small></span></header>
        <div className={styles.allocation} aria-hidden="true">{blocks.map((b,i)=><i key={b.key}
          style={{flex:b.minutes,background:'var(--ring-'+(i+1)+')'}}/>)}{available>total&&<i style={{flex:available-total}}/>}</div>
        <div className={styles.current}><i/><strong>{first.title}</strong><span>Şimdi</span><small>{first.minutes} dk</small></div>
        {blocks.slice(1).map((block,i)=><details key={block.key}>
          <summary><i style={{background:'var(--ring-'+(i+2)+')'}}/><strong>{block.title}</strong><small>{block.minutes} dk</small><ChevronDown size={16}/></summary>
          <p>{block.reason}</p><ol>{block.steps.map((step,index)=><li key={index}>{step}</li>)}</ol>
          <div className={styles.tools}>{canStart&&play(block)}{workActions(block)}</div>
        </details>)}
        {available>total&&<p className={styles.unassigned}>{available-total} dakikanı boş bıraktım.</p>}
      </section>}
    </div>
    <aside className={styles.rail} aria-label="Plan ve hedefler">
      <Goals plan={plan} rank={props.rank} onSettings={onSettings}/>
      {!rest&&!active?<div ref={editor} className={styles.editor}>
        <PlanEditor key={JSON.stringify([plan.checkIn,props.remembered,available,props.allowExam])} {...props}/>
        <div className={styles.hint}><Gauge size={16}/><span>
          {plan.rhythm==='normal'&&plan.typical?'Normal tempon son 28 gündeki '+plan.typical.count+' oturumun ortanca süresine göre belirlendi.':
            'Molalar net çalışma sürene dahil edilmez.'}
          {plan.checkIn&&' Çalıştıkça kalan süren güncellenir.'}
        </span></div>
      </div>:<section className={styles.shortcut}>
        <h2>Son 7 gün</h2>
        <p>{props.activeDays?props.activeDays+' gün · '+duration(props.weeklySeconds)+' çalışma':'Henüz çalışma süresi kaydı yok.'}</p>
        <button className={styles.link} onClick={onReport}>Haftalık özeti aç <ChevronRight size={16}/></button>
        {props.remembered&&<button className={styles.link} onClick={props.reset}>Tercihleri sıfırla</button>}
      </section>}
    </aside>
  </div>;
}
