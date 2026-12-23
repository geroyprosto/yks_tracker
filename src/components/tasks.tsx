'use client';
import {useEffect,useRef,useState} from 'react';
import {Check,ListTodo,MoreHorizontal,Play,Plus,ArrowUp,ArrowDown,Trash2,GripVertical} from 'lucide-react';
import type {AppState,Task,Topic} from '@/lib/domain/types';
import {formatDay,localDate,studyTypes,type CommandFn} from '@/lib/ui';
import {Card,Empty,AddButton} from './primitives';
import {Modal} from './modal';
import {CourseSelector} from './course-selector';
import {TaskWeek} from './task-week';
import {dateChange,firstPlanDay,lastPlanDay} from '@/lib/task-week';
import {addCalendarDays} from '@/lib/yks-countdown';
import {CompletedTasks,type ProgressChange} from './completed-tasks';
import {useTaskReorder} from './use-task-reorder';
import {isCarriedTask,taskExpirationDay} from '@/lib/task-lifetime';
import {dailyTasks,moveCount,taskCardTitle,taskCountLabel,withPlanType} from '@/lib/daily-tasks';
import {TaskDuration} from './task-duration';
import {subjectColor} from '@/lib/subject-color';
import subjectStyles from './subject-color.module.css';
import styles from './tasks.module.css';
const taskViews=[{id:'day',label:'Bugün'},{id:'completed',label:'Tamamlananlar'}] as const;
export type TaskInput=Pick<Task,'title'|'topic_id'|'course_id'|'exam'|'subject'|'planned_minutes'|'difficulty'|'notes'|'study_type'|'priority'|'steps'>;
type RejectedDraft={id:number;input:TaskInput;date:string};
export function Tasks({state,command,busy,requestNew,onNewHandled,initialTaskId}:{initialTaskId?:string;state:AppState;command:CommandFn;busy:boolean;requestNew:boolean;onNewHandled:()=>void}){
 const today=localDate(new Date(),state.settings?.timezone);
 const [view,setView]=useState<'day'|'completed'>('day');const [selectedDate,setSelectedDate]=useState<string|null>(()=>state.tasks.find(t=>t.id===initialTaskId)?.plan_date??null);const [filter,setFilter]=useState('all');const [draft,setDraft]=useState<Task|null|false>(false);const [deleting,setDeleting]=useState<Task|null>(null);
 const formVersion=useRef(0);
 const [rejectedDrafts,setRejectedDrafts]=useState<RejectedDraft[]>([]);
 const [restoring,setRestoring]=useState<number|null>(null);
 const rejectedDraft=rejectedDrafts.find(item=>item.id===restoring);
 useEffect(()=>{if(requestNew)formVersion.current++},[requestNew]);
 const openDraft=(task:Task|null)=>{formVersion.current++;setRestoring(null);setDraft(task)};
 const date=selectedDate??today;
 const selectDate=(day:string)=>setSelectedDate(!day||day===today||day<firstPlanDay||day>lastPlanDay?null:day);
 const searchResult=useRef<HTMLElement|null>(null);
 useEffect(()=>{
   if(!initialTaskId)return;
   const frame=requestAnimationFrame(()=>{
     searchResult.current?.focus({preventScroll:true});
     searchResult.current?.scrollIntoView({block:'center'});
   });
   return()=>cancelAnimationFrame(frame);
 },[initialTaskId]);
 const {scheduled,main,reviews,earlier}=dailyTasks(state.tasks,date,today,state.settings?.timezone);
 const completedTasks=view==='completed'?state.tasks.filter(t=>t.progress===1).map(withPlanType):[];
 const matches=(task:Task)=>filter==='all'||(filter==='done'?task.progress===1:task.progress<1);
 const tasks=main.filter(matches);
 const alt=reviews.filter(matches);
 const overflow=earlier.filter(matches);
 const sortable=tasks.filter(task=>task.plan_date===date);
 const moveTask=(id:string,from:number,to:number)=>{
   const task=sortable[from];
   if(!task||task.id!==id||busy||filter!=='all')return;
   // Reuse the durable adjacent-move queue, including its revision/conflict handling.
   const count=moveCount(scheduled,sortable,from,to);
   for(let step=0;step<count;step++)void command('task.move',{
     id,expected_revision:task.revision+step,direction:to<from?'up':'down',
   });
 };
 const reorder=useTaskReorder(sortable,busy||view!=='day'||filter!=='all',moveTask);
 const close=()=>{formVersion.current++;setRestoring(null);setDraft(false);onNewHandled()};
 const restoreRejected=(item:RejectedDraft)=>{formVersion.current++;setView('day');setSelectedDate(item.date);setFilter('all');setRestoring(item.id);setDraft(null)};
 const [reopen,setReopen]=useState<{task:Task;change:ProgressChange}|null>(null);
 const [reopening,setReopening]=useState(false);
 const updateProgress=(task:Task,change:ProgressChange)=>{
   // Opening an expired task on its old plan day would subject it to automatic cleanup.
   if(task.progress===1&&taskExpirationDay(task)<=today){
     setReopen({task,change});
     return;
   }
   void command('task.update',{id:task.id,expected_revision:task.revision,...change});
 };
 const showPlan=(day:string)=>{setView('day');selectDate(day);setFilter('all')};
 const confirmReopen=async()=>{
   if(!reopen||busy||reopening)return;
   const {task,change}=reopen;
   setReopening(true);
   try{
     if(await command('task.update',{id:task.id,expected_revision:task.revision,...change,...dateChange(task,today,state.tasks,true)})){
       showPlan(today);
       setReopen(null);
     }
   }finally{setReopening(false)}
 };
 const saveTask=async(input:TaskInput,planDate:string)=>{
   if(draft){
     const willReopen=draft.progress===1&&input.steps.some(step=>!step.completed);
     const change=dateChange(draft,planDate,state.tasks,willReopen);
     if(await command('task.update',{...input,...change,id:draft.id,expected_revision:draft.revision})){
       if(change.plan_date||willReopen)showPlan(change.plan_date??draft.plan_date);
       close();
     }
     return;
   }
   let acceptedVersion:number|undefined;
   const saved=await command('task.create',{...input,plan_date:planDate},{onAccepted:()=>{
     showPlan(planDate);
     if(restoring!==null)setRejectedDrafts(items=>items.filter(item=>item.id!==restoring));
     close();acceptedVersion=formVersion.current;
   }});
   if(!saved&&acceptedVersion!==undefined){
     const rejectedId=acceptedVersion;
     setRejectedDrafts(items=>[...items,{id:rejectedId,input,date:planDate}]);
     // A late rejection must not replace a newer open form or its inputs.
     if(formVersion.current===acceptedVersion){formVersion.current++;setSelectedDate(planDate);setRestoring(rejectedId);setDraft(null);}
   }
 };
 const renderTasks=(items:Task[],secondary=false)=><div className="task-list">{items.map((task,i)=><article className={'task-item '+(reorder.draggingId===task.id?styles.dragging:'')} key={task.id} data-task-id={task.id} ref={initialTaskId===task.id?searchResult:undefined} tabIndex={initialTaskId===task.id?-1:undefined}>
 <div className="task-main"><button className={'check-button '+(task.progress===1?'checked':'')} aria-label={task.title+(task.progress===1?' tamamlamasını geri al':' görevini tamamla')} disabled={busy} onClick={()=>updateProgress(task,{progress:task.progress===1?0:1,steps:task.steps.map(s=>({...s,completed:task.progress!==1}))})}>{task.progress===1?<Check size={15}/>:task.progress>0?<span/>:null}</button><div className="task-description"><div className="task-tags">{isCarriedTask(task,today)&&<span className="pill">{formatDay(task.plan_date,{day:'numeric',month:'short'})} planı · {formatDay(taskExpirationDay(task),{day:'numeric',month:'short'})} tarihinde silinir</span>}{task.subject&&<span className={'pill '+subjectStyles.subjectLabel} data-subject-color={subjectColor(task.subject)}>{task.exam} {task.subject}</span>}<span>{task.study_type}</span>{task.priority==='high'&&<span className="priority">Öncelikli</span>}{task.priority==='low'&&<span className="pill">Düşük öncelik</span>}</div><h3 className={task.progress===1?'done':''}>{taskCardTitle(task)}</h3>{task.resource&&<p>{task.resource}</p>}<div className="task-meta"><TaskDuration key={task.id} task={task} busy={busy} command={command}/><span>{{easy:'Kolay',medium:'Orta',hard:'Zor'}[task.difficulty]}</span><span>%{Math.round(task.progress*100)} tamamlandı</span></div></div><button className="icon-button" aria-label={task.title+' düzenle'} disabled={busy} onClick={()=>openDraft(task)}><MoreHorizontal size={20}/></button></div>
 {task.steps.length>0&&<div className="substeps">{task.steps.map(step=><label key={step.id}><input type="checkbox" checked={step.completed} disabled={busy} onChange={e=>updateProgress(task,{steps:task.steps.map(s=>s.id===step.id?{...s,completed:e.target.checked}:s)})}/>{step.title}</label>)}</div>}
 <div className="task-actions"><div className={styles.reorderControls}>{!secondary&&view==='day'&&task.plan_date===date&&<><button className="icon-button" aria-label={task.title+' yukarı taşı'} disabled={busy||filter!=='all'||items[i-1]?.plan_date!==task.plan_date} onClick={()=>moveTask(task.id,i,i-1)}><ArrowUp size={16}/></button><button className="icon-button" aria-label={task.title+' aşağı taşı'} disabled={busy||filter!=='all'||items[i+1]?.plan_date!==task.plan_date} onClick={()=>moveTask(task.id,i,i+1)}><ArrowDown size={16}/></button><button type="button" className={'icon-button '+styles.dragHandle} data-task-drag-handle aria-label={task.title+' sürükleyerek taşı'} aria-describedby="task-reorder-help" disabled={busy||filter!=='all'||sortable.length<2} {...reorder.handleProps(task)}><GripVertical size={18}/></button></>}</div><button className="text-button" disabled={busy||task.progress===1||state.sessions.some(s=>s.status!=='finished')} onClick={()=>void command('timer.start',{title:task.title,task_id:task.id,topic_id:task.topic_id,subject:task.subject,...(task.course_id?{course_id:task.course_id}:{}),study_type:task.study_type,mode:'stopwatch',target_seconds:null})}><Play size={15}/>Çalışmaya başla</button></div>
 </article>)}</div>;
 return <>
 <div className={styles.controls}>
 <div className={styles.tabs} role="tablist" aria-label="Görev görünümü" onKeyDown={event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const index=taskViews.findIndex(tab=>tab.id===view);
  const next=taskViews[event.key==='Home'?0:event.key==='End'?taskViews.length-1:(index+(event.key==='ArrowRight'?1:-1)+taskViews.length)%taskViews.length].id;
  setView(next);
  event.currentTarget.querySelector<HTMLButtonElement>('#tasks-'+next+'-tab')?.focus();
 }}>
  {taskViews.map(tab=><button key={tab.id} type="button" role="tab" id={'tasks-'+tab.id+'-tab'} aria-controls={'tasks-'+tab.id+'-panel'} aria-selected={view===tab.id} tabIndex={view===tab.id?0:-1} onClick={()=>setView(tab.id)}>{tab.id==='day'&&date!==today?'Günlük plan':tab.label}</button>)}
 </div>
 <AddButton onClick={()=>openDraft(null)}/>
 </div>
 {taskViews.map(({id:panel})=><div key={panel} className={styles.panel} role="tabpanel" id={'tasks-'+panel+'-panel'} aria-labelledby={'tasks-'+panel+'-tab'} hidden={view!==panel}>{view===panel&&<>
 {view==='day'&&<TaskWeek state={state} date={date} today={today} select={selectDate}/>}
 <div className={'toolbar '+styles.toolbar}>
  <div className="toolbar-group">
   {view==='day'&&<>
    <label className="inline-label">Plan tarihi<input type="date" min={firstPlanDay} max={lastPlanDay} value={date} onChange={e=>selectDate(e.target.value)}/></label>
    <select aria-label="Görev durumu" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Tüm görevler</option><option value="open">Devam edenler</option><option value="done">Tamamlananlar</option></select>
   </>}
   {view==='completed'&&<p className={styles.context}>{taskCountLabel(completedTasks)} · Derslere göre</p>}
  </div>
 </div>
 {view==='completed'?<CompletedTasks state={state} tasks={completedTasks} onProgress={updateProgress} busy={busy} onEdit={openDraft}/>:<Card className={!tasks.length&&!alt.length?'ambient-card':''} title={date===today?'Bugünün planı':'Günlük plan'} action={<span className="pill">{tasks.length} görev</span>}>
 {!tasks.length&&!alt.length&&!overflow.length?<Empty icon={<ListTodo size={30}/>} title={main.length||reviews.length?'Bu görünümde görev yok':'Planına yer aç'} text={main.length||reviews.length?filter==='done'?'Bu gün için henüz tamamlanan görev yok.':'Bu günün tüm görevleri tamamlandı.':'Bir görev ekle, çalışma süresini belirle ve ilerlemeyi adım adım takip et.'} action={main.length||reviews.length?<button className="button secondary" onClick={()=>setFilter('all')}>Tüm görevleri göster</button>:<button className="button secondary" onClick={()=>openDraft(null)}><Plus size={17}/>İlk görevi ekle</button>}/>:renderTasks([...reorder.orderedItems,...tasks.filter(task=>task.plan_date!==date)])}
 {alt.length>0&&<details className={styles.extra} key={'review-'+date} open={alt.some(t=>t.id===initialTaskId)||!tasks.length}>
   <summary>Alt görevler · Tekrarlar ({alt.filter(t=>t.progress===1).length}/{alt.length})</summary>
   {renderTasks(alt,true)}
 </details>}
 {overflow.length>0&&<details className={styles.extra} key={'prior-'+date}>
   <summary>Önceki planlarda kalan diğer işler</summary>
   {renderTasks(overflow,true)}
 </details>}
 </Card>}
 <span id="task-reorder-help" className="sr-only">Tutamacı sürükleyip bırakarak sırayı değiştir. İptal etmek için Escape tuşuna bas. Klavyeyle yukarı ve aşağı taşı düğmelerini kullan. Sıralama için tüm görevleri göster.</span><span className="sr-only" role="status" aria-live="polite">{reorder.draggingId?'Görev taşınıyor. Bırakarak yeni sırayı kaydet.':''}</span>
 <p className="footnote">Yüksek öncelikli açık görevler plan gününden sonra iki gün tutulur. Diğer açık görevler gün sonunda silinir.</p>
 <p className="footnote">Görev tamamlamak konunun öğrenme düzeyini değiştirmez. Alt adımlar varsa her adım eşit pay alır.</p>
 </>}</div>)}
 {rejectedDrafts.filter(item=>item.id!==restoring).map(item=><p className="notice" role="status" key={item.id}>“{item.input.title}” kaydedilemedi. <button type="button" className="text-button" aria-label={item.input.title+' yeniden aç'} onClick={()=>restoreRejected(item)}>Kaydedilemeyen görevi yeniden aç</button></p>)}
 {(requestNew||draft!==false)&&!deleting&&<Modal title={draft?'Görevi düzenle':'Yeni görev'} onClose={close}><TaskForm key={draft?draft.id:restoring!==null?'rejected-'+restoring:'new'} state={state} task={draft||null} busy={busy} onClose={close} onDelete={()=>{if(draft){setDeleting(draft);setDraft(false)}}} today={today} date={draft?draft.plan_date:rejectedDraft?.date??(view==='day'?date:today)} initial={rejectedDraft?.input} onSave={saveTask}/></Modal>}
 {reopen&&<Modal title="Görevi yeniden aç" onClose={()=>setReopen(null)}>
   <p className="task-delete-confirm"><strong>{reopen.task.title}</strong> için eski planın süresi doldu. Görev yeniden açıldığında bugünkü planın sonuna taşınacak. {reopen.change.progress===0&&reopen.change.steps.length>0?'Tüm alt adımlar yeniden açılacak.':''}</p>
   <div className="form-actions">
     <button type="button" className="button secondary" data-initial-focus disabled={reopening} onClick={()=>setReopen(null)}>Vazgeç</button>
     <button type="button" className="button primary" disabled={busy||reopening} onClick={confirmReopen}>Bugüne taşı ve yeniden aç</button>
   </div>
 </Modal>}
 {deleting&&<Modal title="Görevi sil" onClose={()=>setDeleting(null)}><p className="task-delete-confirm"><strong>{deleting.title}</strong> görevi planından silinecek. Kaydedilmiş çalışma süreleri korunacak.</p><div className="form-actions"><button type="button" className="button secondary" onClick={()=>setDeleting(null)}>Vazgeç</button><button type="button" className="button primary" disabled={busy} onClick={async()=>{if(await command('task.delete',{id:deleting.id,expected_revision:deleting.revision}))setDeleting(null)}}><Trash2 size={16}/>Görevi sil</button></div></Modal>}
 </>;
}
export function ReviewTaskDialog({state, topic, command, onClose, busy, initialDate, initialMinutes}: {
 initialDate?:string; initialMinutes?:number;
 state:AppState; topic:Topic; command:CommandFn; onClose:()=>void; busy:boolean;
}){
 const today=localDate(new Date(), state.settings?.timezone);
 // A similarly named school course or an archived course must never receive this task.
 const course=state.education?.courses.find(c=>c.context==='yks'&&!c.archived&&c.exam===topic.exam&&c.catalog_subject===topic.subject);
 const initial:TaskInput={
   title:('Tekrar · ' + topic.name).slice(0,240).replace(/[\uD800-\uDBFF]$/,''), topic_id:topic.id, course_id:course?.id??null,
   exam:topic.exam, subject:topic.subject, study_type:'Tekrar', priority:'normal', difficulty:'medium',
   planned_minutes:initialMinutes??40, notes:'', steps:[],
 };
 return <Modal title="Tekrar planla" onClose={onClose}>
   <TaskForm state={state} task={null} date={initialDate??today} today={today} initial={initial} linkedTopic={topic} busy={busy}
     onClose={onClose} onSave={async (input,plan_date)=>{
       if(await command('task.create',{...input,plan_date}))onClose();
     }}/>
 </Modal>;
}

export function TaskForm({state,task,initial,busy:pending,onSave,onClose,onDelete,today,date,linkedTopic}:{
 today:string;date:string;state:AppState;task:Task|null;initial?:TaskInput;busy:boolean;linkedTopic?:Topic;
 onSave:(payload:TaskInput,planDate:string)=>Promise<void>;onClose:()=>void;onDelete?:()=>void;
}){
 const values=task??initial;
 const submitting=useRef(false);
 const [saving,setSaving]=useState(false);
 const busy=pending||saving;
 const [topic,setTopic]=useState(values?.topic_id??'');
 const [courseId,setCourseId]=useState(values?.course_id??'');
 const [contextChanged,setContextChanged]=useState(false);
 const modern=Boolean(state.education?.profile);
 const [steps,setSteps]=useState(values?.steps??[]);
 const [details,setDetails]=useState<boolean|null>(values&&(!linkedTopic||values.steps.length)?true:null);
 const willReopen=task?.progress===1&&steps.some(step=>!step.completed);
 const editableDay=task?.progress!==1||willReopen;
 const [selectedDay,setPlanDate]=useState(date<today&&(!task||task.progress===1)?today:date);
 const planDate=editableDay?selectedDay:date;
 const [priority,setPriority]=useState<Task['priority']>(values?.priority??'normal');
 const tomorrow=addCalendarDays(today,1)!;
 const past=planDate<today;
 const expired=past&&editableDay&&(willReopen||!task||priority!=='high'||planDate!==task.plan_date||taskExpirationDay(task)<=today);
 const moving=task&&planDate!==task.plan_date&&Boolean(planDate);
 return <form className="form-grid" onSubmit={async e=>{
   e.preventDefault();
   if(submitting.current||expired||busy)return;
   submitting.current=true;
   setSaving(true);
   const form=new FormData(e.currentTarget);
   const chosen=state.topics.find(t=>t.id===topic);
   const course=state.education?.courses.find(item=>item.id===courseId);
   const original=!contextChanged?values:undefined;
   const subject=modern
     ? original?original.subject:chosen?.subject??course?.name??null
     : chosen?.subject??(topic?original?.subject??null:String(form.get('subject')||'')||null);
   try{
     await onSave({
       title:String(form.get('title')??'').trim(), topic_id:topic||null,
       ...(modern?{course_id:courseId||null}:{}),
       exam:original?original.exam:chosen?.exam??course?.exam??null, subject,
       planned_minutes:Number(form.get('planned_minutes')),
       difficulty:(form.get('difficulty')??'medium') as Task['difficulty'],
       notes:String(form.get('notes')??''), study_type:String(form.get('study_type')) as Task['study_type'],
       priority,steps,
     },planDate);
   }finally{submitting.current=false;setSaving(false)}
 }}>
 <label className="span-2">Görev başlığı<input name="title" required pattern=".*\S.*" maxLength={240} defaultValue={values?.title} placeholder="Örn. Polinomlar: iki test ve yanlış analizi" autoFocus/></label>
 {editableDay&&<div className={'span-2 '+styles.dayPicker}>
   <label>Görev günü<input type="date" required value={planDate} min={task&&!willReopen&&past&&planDate===task.plan_date?task.plan_date:today} max={lastPlanDay} onChange={e=>setPlanDate(e.target.value)}/></label>
   <button type="button" aria-pressed={planDate===today} onClick={()=>setPlanDate(today)}>Bugün</button>
   <button type="button" aria-pressed={planDate===tomorrow} onClick={()=>setPlanDate(tomorrow)}>Yarın</button>
 </div>}
 {expired?<p className="notice span-2" role="alert">Bu görev geçmiş bir günde tutulamaz. Bugünü veya ileri bir tarihi seç.</p>:willReopen?<p className="notice span-2" role="status">Yeni alt adımı kaydettiğinde görev {formatDay(planDate)} planında yeniden açılacak.</p>:moving?<p className="footnote span-2" role="status">Görev {formatDay(planDate)} planının sonuna eklenecek. İlerleme ve alt adımlar korunur.</p>:!task&&date<today&&planDate===today?<p className="footnote span-2">Geçmiş bir gün görüntülüyorsun. Yeni görev için bugün seçildi.</p>:null}
 <label className="span-2">Planlanan net dakika<input type="number" min="0" max="1440" name="planned_minutes" defaultValue={values?.planned_minutes??40} required/></label>
 {linkedTopic?<p className={'span-2 footnote '+styles.linkedTopic}>{linkedTopic.exam} · {linkedTopic.subject} · {linkedTopic.name}</p>:modern?<div className="span-2"><CourseSelector state={state} value={courseId} onChange={id=>{setCourseId(id);setTopic('');setContextChanged(true);}} disabled={busy} label="Ders (isteğe bağlı)"/></div>:!topic&&<label className="span-2">Ders (isteğe bağlı)<input name="subject" defaultValue={values?.subject??''} placeholder="Örn. AYT Fizik"/></label>}
 <label>Çalışma türü<select name="study_type" defaultValue={values?.study_type??'Soru çözümü'}>{studyTypes.map(s=><option key={s}>{s}</option>)}</select></label>
 <label>Öncelik<select name="priority" value={priority} onChange={e=>setPriority(e.target.value as Task['priority'])}><option value="low">Düşük</option><option value="normal">Normal</option><option value="high">Yüksek</option></select></label>
 {!task&&<button type="button" className={'span-2 text-button '+styles.more} aria-expanded={Boolean(details)} aria-controls="task-details" onClick={()=>setDetails(!details)}>{details?'Ayrıntıları gizle':'Alt adımlar, zorluk ve notlar'}</button>}
 <div className={'span-2 '+styles.extras} id="task-details" hidden={!details}>
 {details!==null&&<><label>Zorluk<select name="difficulty" defaultValue={values?.difficulty??'medium'}><option value="easy">Kolay</option><option value="medium">Orta</option><option value="hard">Zor</option></select></label>
 <fieldset className="span-2"><legend>Alt adımlar</legend>{steps.map((step,i)=><div className="step-edit" key={step.id}><input aria-label={(i+1)+'. alt adım'} maxLength={240} required pattern=".*\S.*" onInvalid={()=>setDetails(true)} value={step.title} onChange={e=>setSteps(steps.map(s=>s.id===step.id?{...s,title:e.target.value}:s))}/><button type="button" className="text-button" onClick={()=>setSteps(steps.filter(s=>s.id!==step.id))}>Kaldır</button></div>)}<button type="button" className="text-button" disabled={steps.length>=100} onClick={()=>setSteps([...steps,{id:crypto.randomUUID(),title:'',completed:false}])}><Plus size={15}/>Alt adım ekle</button></fieldset>
 <label className="span-2">Notlar<textarea name="notes" maxLength={10000} rows={3} defaultValue={values?.notes}/></label></>}
 </div>
 {!state.authenticated&&<p className="notice span-2">Görevlerini kaydetmek için hesabınla giriş yap.</p>}
 <div className="form-actions span-2">{task&&onDelete&&<button className="text-button task-delete-trigger" type="button" disabled={busy||!state.authenticated} onClick={onDelete}><Trash2 size={15}/>Sil</button>}<button className="button secondary" type="button" onClick={onClose}>Vazgeç</button><button className="button primary" disabled={busy||expired||!state.authenticated}>{busy?'Kaydediliyor…':'Görevi kaydet'}</button></div>
 </form>
}

