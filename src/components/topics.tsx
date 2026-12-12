'use client';
import {useContext,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowUpRight,CalendarPlus,Bookmark,BookOpen,Check,ChevronDown,Search,X} from 'lucide-react';
import type {AppState,Topic} from '@/lib/domain/types';
import {ReviewTaskDialog} from './tasks';
import {TopicReviews} from './topic-reviews';
import {reviewMinutes,topicReviewPlan,type ReviewSuggestion} from '@/lib/topic-reviews';
import {formatDay,localDate,masteryLabels,type CommandFn,duration} from '@/lib/ui';
import {isExcludedTytSubject} from '@/lib/topic-visibility';
import {filterTopicMap,indexTopicMap,topicParentOptions} from '@/lib/topic-map';
import {Card,Empty,AddButton} from './primitives';
import {Modal,ModalErrorContext} from './modal';
import styles from './topics.module.css';

const shortMasteryLabels=['Başlanmadı','Öğreniyorum','Anlatım bitti','Soru çözüyorum','Hâkimim'];

export function Topics({state,command,busy,initialTopicId,onOpenTask}:{onOpenTask?:(id:string)=>void;state:AppState;command:CommandFn;busy:boolean;initialTopicId?:string}){
 const [query,setQuery]=useState('');
 const [exam,setExam]=useState('all');
 const [level,setLevel]=useState('all');
 const [planning,setPlanning]=useState<{topic:Topic;date?:string;minutes?:number}|null>(null);
 const [duplicate,setDuplicate]=useState(false);
 const modalError=useContext(ModalErrorContext);
 const [reviewOnly,setReviewOnly]=useState(false);
 const [topicId,setTopicId]=useState(initialTopicId);
 const searchInput=useRef<HTMLInputElement>(null);
 const reviewFilter=useRef<HTMLButtonElement>(null);
 const linkedTopic=useRef<HTMLButtonElement>(null);
 const [selected,setSelected]=useState<Topic|null|false>(false);
 const [openMasteryId,setOpenMasteryId]=useState<string|null>(null);
 const [openGroups,setOpenGroups]=useState<Record<string,boolean>>({});
 const [subjectError,setSubjectError]=useState('');
 const openTrigger=useRef<HTMLButtonElement|null>(null);

 useEffect(()=>{
  if(!topicId)return;
  const frame=requestAnimationFrame(()=>{
   linkedTopic.current?.focus({preventScroll:true});
   linkedTopic.current?.scrollIntoView({block:'center'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[topicId]);

 useEffect(()=>{
  if(!openMasteryId)return;
  const closeOnOutsideClick=(event:PointerEvent)=>{
   if(event.target instanceof Element&&!event.target.closest('[data-topic-mastery-control]'))setOpenMasteryId(null);
  };
  const closeOnEscape=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){
    setOpenMasteryId(null);
    openTrigger.current?.focus();
   }
  };
  document.addEventListener('pointerdown',closeOnOutsideClick);
  document.addEventListener('keydown',closeOnEscape);
  return ()=>{
   document.removeEventListener('pointerdown',closeOnOutsideClick);
   document.removeEventListener('keydown',closeOnEscape);
  };
 },[openMasteryId]);

 const canPlan=state.authenticated&&(state.education?.profile?.modules.tasks??true);
 const today=localDate(new Date(),state.settings?.timezone);
 const topicMap=useMemo(()=>indexTopicMap(state.topics),[state.topics]);
 const {visibleTopics,completedTopics,reviewTotal}=topicMap;
 const {groups:topicGroups,count,active,reviewCount}=useMemo(
  ()=>filterTopicMap(topicMap,{exam,level,query,reviewOnly,topicId}),[topicMap,exam,level,query,reviewOnly,topicId]);
 const reviews=useMemo(()=>topicReviewPlan(state,today,canPlan?topicGroups.flatMap(group=>group.topics):[]),
  [state,today,canPlan,topicGroups]);
 const {planned,openTasks,suggestions}=reviews;
 function planReview(item:ReviewSuggestion){
  setPlanning({topic:item.topic,date:item.slot?.date??(item.earliest>today?item.earliest:today),minutes:reviewMinutes});
 }
 const saveReview:CommandFn=(type,payload,options)=>{
  // The visible state can change in another tab while the task form is open.
  if(type==='task.create'&&planning&&planned.has(planning.topic.id)){
   setDuplicate(true);
   return Promise.resolve(false);
  }
  return command(type,payload,options);
 };
 const searchValue=topicId?visibleTopics.find(t=>t.id===topicId)?.name??'':query;
 const totalTopics=visibleTopics.length;
 const hasLegacyTopics=visibleTopics.some(t=>t.source.startsWith('Düzenlenebilir başlangıç listesi'));
 const completionPercent=totalTopics===0?0:completedTopics===totalTopics?100:Math.min(99,Math.round(completedTopics/totalTopics*100));
 function resetFilters(){
  setTopicId(undefined);
  setQuery('');
  setExam('all');
  setLevel('all');
  setReviewOnly(false);
  setOpenMasteryId(null);
  searchInput.current?.focus();
 }
 function toggleReview(topic:Topic){
  if(reviewOnly)reviewFilter.current?.focus({preventScroll:true});
  void command('topic.update',{id:topic.id,expected_revision:topic.revision,review_requested:!topic.review_requested});
 }

 return <>
 {planning&&canPlan&&<ModalErrorContext value={duplicate?'Bu konu için açık bir tekrar görevi var. Tekrar takviminden tarihini kontrol edebilirsin.':modalError}>
  <ReviewTaskDialog key={planning.topic.id} state={state} topic={planning.topic} initialDate={planning.date}
   initialMinutes={planning.minutes} command={saveReview} busy={busy} onClose={()=>{setPlanning(null);setDuplicate(false)}}/>
 </ModalErrorContext>}
 <section className={styles.completionCard} aria-labelledby="topic-completion-title">
  <div className={styles.completionHeader}>
   <div className={styles.completionCopy}>
    <span className={styles.completionEyebrow}><Check size={13} aria-hidden="true"/> KONU İLERLEMEN</span>
    <h2 id="topic-completion-title">{totalTopics===0?'İlk konunla başla':completedTopics+' / '+totalTopics+' konu tamamlandı'}</h2>
    <p>“Konuya hâkimim” düzeyindeki başlıklar tamamlandı sayılır.</p>
   </div>
   <div className={styles.completionValue} aria-label={'Yüzde '+completionPercent+' tamamlandı'}><strong>%{completionPercent}</strong><span>tamamlandı</span></div>
  </div>
  <div className={styles.completionTrack} role="progressbar" aria-label="Tamamlanan konular" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completionPercent} aria-valuetext={completedTopics+' / '+totalTopics+' konu tamamlandı'}>
   <span className={styles.completionFill} style={{width:completionPercent+'%'}}/>
  </div>
  <div className={styles.completionFooter}><span>TYT + AYT toplamı · arama ve filtrelerden bağımsız</span><span>{totalTopics===0?'Henüz konu yok':totalTopics-completedTopics+' konu kaldı'}</span></div>
 </section>
 <div className="notice"><BookOpen size={18}/><span>{hasLegacyTopics?'Önceki plandan kalan başlıklar işaretlendi ve kayıtlı ilerlemen korundu. 2027 kapsamı kesinleştiğinde konu listeni gözden geçir.':'Konu başlıkları kaynak listelerden derlendi. 2027 kapsamı kesinleştiğinde konu listeni gözden geçir.'}</span></div>
 <Card title="Konu haritan" action={<AddButton onClick={()=>{setSubjectError('');setSelected(null)}}>Konu ekle</AddButton>}>
  <div className={styles.filters} role="group" aria-label="Konu filtreleri">
   <div className="search-input">
    <Search size={17} aria-hidden="true"/>
    <input ref={searchInput} aria-label="Konu ara" placeholder="Sınav, ders veya konu ara…" value={searchValue}
     onFocus={event=>{if(topicId)event.currentTarget.select()}}
     onChange={event=>{setTopicId(undefined);setQuery(event.target.value)}}/>
   </div>
   <select aria-label="Sınav" value={exam} onChange={e=>setExam(e.target.value)}>
    <option value="all">TYT + AYT</option><option>TYT</option><option>AYT</option>
   </select>
   <select aria-label="Öğrenme düzeyi filtresi" value={level} onChange={e=>setLevel(e.target.value)}>
    <option value="all">Tüm düzeyler</option>{masteryLabels.map((s,i)=><option key={s} value={i}>{s}</option>)}
   </select>
  </div>
  <div className={styles.filterSummary}>
   <button type="button" ref={reviewFilter} className={styles.reviewFilter} aria-pressed={reviewOnly} onClick={()=>setReviewOnly(!reviewOnly)}>
    <Bookmark size={15} aria-hidden="true" fill={reviewOnly?'currentColor':'none'}/>Tekrar listem <span>{reviewCount}</span>
   </button>
   {active&&<button type="button" className={styles.reset} aria-label="Filtreleri temizle" onClick={resetFilters}><X size={14} aria-hidden="true"/>Temizle</button>}
   <span className={styles.resultCount} role="status">{count} başlık</span>
  </div>
  {canPlan&&<TopicReviews onOpenTask={onOpenTask} suggestions={suggestions} planned={planned} today={today} busy={busy} onPlan={planReview}/>}
  {totalTopics===0?<Empty icon={<BookOpen size={28}/>} title="Konu haritanı oluştur" text="Hesap kurulumu ve başlangıç kataloğu yüklemesinden sonra derslerin burada görünecek. Kendi başlıklarını da ekleyebilirsin."/>:
   reviewOnly&&reviewTotal===0?<Empty icon={<Bookmark size={28}/>} title="Tekrar listen boş" text="Yeniden çalışmak istediğin konuları yanlarındaki yer imiyle bu listeye ekleyebilirsin."/>:
   count===0?<Empty icon={<Search size={28}/>} title="Eşleşen konu yok" text="Aramayı veya filtreleri değiştirerek başka konuları görebilirsin."/>:
  <div className={styles.topicGroups}>{topicGroups.map((group,index)=>{
   const defaultOpen=active||index===0;
   const groupViewKey=active?JSON.stringify([exam,level,query,reviewOnly,topicId,group.key]):group.key;
   const isOpen=openGroups[groupViewKey]??defaultOpen;
   const groupPercent=group.completed===group.total?100:Math.min(99,Math.round(group.completed/group.total*100));
   return <section className={styles.groupSection} key={group.key}>
    <h3 className={styles.groupHeading}><button type="button" className={styles.groupToggle} aria-expanded={isOpen} aria-controls={'topic-group-'+index} onClick={()=>setOpenGroups(current=>({...current,[groupViewKey]:!(current[groupViewKey]??defaultOpen)}))}>
     <span className={styles.groupExam}>{group.exam}</span>
     <span className={styles.groupInfo}><strong>{group.subject}</strong><small>{group.completed} / {group.total} tamamlandı{count!==totalTopics?' · '+group.topics.length+' gösteriliyor':''}</small></span>
     <span className={styles.groupMeter} aria-hidden="true"><span style={{width:groupPercent+'%'}}/></span>
     <ChevronDown className={styles.groupChevron} size={17} aria-hidden="true"/>
    </button></h3>
    <div className={styles.groupBody} id={'topic-group-'+index} hidden={!isOpen}>{isOpen&&group.topics.map(t=>
   <div className={'topic-row '+styles.topicRow} key={t.id}>
    <div className={styles.topicCopy}>
     <div className={styles.topicMeta}><span className="eyebrow">{t.exam} · {t.subject}</span>{t.source.startsWith('Düzenlenebilir başlangıç listesi')&&<span className={styles.legacyBadge}>Önceki plan</span>}</div>
     <button ref={topicId===t.id?linkedTopic:undefined} className="topic-name" disabled={busy} onClick={()=>{setSubjectError('');setSelected(t)}}>{t.name}<ArrowUpRight size={15}/></button>
     {t.parent_id&&<small>Alt konu</small>}
     {canPlan&&(t.review_requested||planned.has(t.id))&&<div className={styles.plan}>
      {!planned.has(t.id)&&<button type="button" className="text-button" aria-label={t.name+' için tekrar planla'}
       disabled={busy} onClick={()=>{
        const suggestion=suggestions.find(s=>s.topic.id===t.id);
        if(suggestion?.slot)planReview(suggestion);
        else setPlanning({topic:t});
       }}><CalendarPlus size={15}/>Tekrar planla</button>}
      {(planned.has(t.id)||openTasks.has(t.id))&&<small>Açık görev · {formatDay((planned.get(t.id)?.task??openTasks.get(t.id))!.plan_date,{day:'numeric',month:'short',year:'numeric'})}</small>}
     </div>}
     {t.review_requested&&t.next_step.trim()&&<p className={styles.nextStep}><strong>Sonraki adım</strong> {t.next_step}</p>}
    </div>
    <button type="button" className={styles.reviewAction} data-saved={t.review_requested}
     disabled={busy||!state.authenticated} onClick={()=>toggleReview(t)}
     title={t.review_requested?'Tekrar listesinden çıkar':'Tekrar listesine ekle'}
     aria-label={t.name+(t.review_requested?' tekrar listesinden çıkar':' tekrar listesine ekle')}>
     <Bookmark size={16} aria-hidden="true" fill={t.review_requested?'currentColor':'none'}/>
     <span>{t.review_requested?'Listemde':'Tekrara ekle'}</span>
    </button>
    <div className={styles.masteryControl} data-topic-mastery-control data-level={t.mastery}>
     <button type="button" className={styles.masteryTrigger} aria-label={`${t.name} öğrenme düzeyi: ${masteryLabels[t.mastery]}`} aria-expanded={openMasteryId===t.id} aria-controls={openMasteryId===t.id?`mastery-options-${t.id}`:undefined} disabled={busy} onClick={e=>{openTrigger.current=e.currentTarget;setOpenMasteryId(current=>current===t.id?null:t.id)}}>
      <span className={styles.masteryDot}/><span className={styles.masteryLabel}>{shortMasteryLabels[t.mastery]??masteryLabels[t.mastery]}</span><ChevronDown size={15} aria-hidden="true"/>
     </button>
     <div className={styles.masteryProgress} aria-hidden="true">{[1,2,3,4].map(step=><span key={step} className={t.mastery>=step?styles.filled:''}/>)}</div>
     {openMasteryId===t.id&&<div id={`mastery-options-${t.id}`} className={styles.masteryMenu} role="group" aria-label={`${t.name} öğrenme düzeyi seçimi`}>
      <span className={styles.menuHeading}>Öğrenme düzeyi</span>
      {masteryLabels.map((label,i)=><button type="button" key={label} className={styles.masteryOption} data-level={i} aria-pressed={t.mastery===i} disabled={busy} onClick={()=>{setOpenMasteryId(null);openTrigger.current?.focus();if(t.mastery!==i)void command('topic.update',{id:t.id,expected_revision:t.revision,mastery:i})}}><span className={styles.optionStep}>{i===0?'–':i}</span><span>{label}</span>{t.mastery===i&&<Check size={15} aria-hidden="true"/>}</button>)}
     </div>}
    </div>
   </div>
  )}</div></section>})}</div>}
 </Card>
 {selected!==false&&<Modal title={selected?selected.name:'Yeni konu'} onClose={()=>setSelected(false)}>
 <form className="form-grid" onSubmit={async e=>{
  e.preventDefault();
  const f=new FormData(e.currentTarget);
  if(f.get('exam')==='TYT'&&isExcludedTytSubject(String(f.get('subject')??''))){
   setSubjectError('TYT Tarih, Felsefe ve Din Kültürü konuları bu sayfada gösterilmiyor. Başka bir ders seç.');
   return;
  }
  setSubjectError('');
  const data={
   name:f.get('name'),exam:f.get('exam'),subject:f.get('subject'),parent_id:f.get('parent_id')==='root'?null:f.get('parent_id'),
   mastery:Number(f.get('mastery')),notes:f.get('notes'),source:f.get('source'),next_step:f.get('next_step'),
   review_requested:f.get('review_requested')==='on',
  };
  if(await command(selected?'topic.update':'topic.create',selected?{...data,id:selected.id,expected_revision:selected.revision}:data))setSelected(false);
 }}>
 <label className="span-2">Konu adı<input name="name" required maxLength={240} defaultValue={selected?.name??''} autoFocus/></label>
 <TopicPlacement topics={visibleTopics} selected={selected} defaultExam={exam==='AYT'?'AYT':'TYT'} error={subjectError} clearError={()=>setSubjectError('')}/>
 <label className="span-2">Öğrenme düzeyi<select name="mastery" defaultValue={selected?.mastery??0}>{masteryLabels.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label>
 <label className="span-2">Kaynaklar<input name="source" maxLength={1000} defaultValue={selected?.source??''}/></label><label className="span-2">Notlar<textarea name="notes" rows={3} maxLength={10000} defaultValue={selected?.notes??''}/></label><label className="span-2">Sonraki adım<input name="next_step" maxLength={1000} defaultValue={selected?.next_step??''}/></label><label className="checkbox-label span-2"><input name="review_requested" type="checkbox" defaultChecked={selected?.review_requested??false}/>Tekrar listeme ekle (öğrenme düzeyini değiştirmez)</label>
 {selected&&<div className="span-2 topic-details"><p>Kaydedilen net süre: <strong>{duration(state.sessions.filter(s=>s.topic_id===selected.id).reduce((a,s)=>a+s.accumulated_seconds,0))}</strong></p><h3>Düzey geçmişi</h3>{state.topic_history.filter(h=>h.topic_id===selected.id).length===0?<p>Henüz düzey değişikliği yok.</p>:state.topic_history.filter(h=>h.topic_id===selected.id).map(h=><p key={h.id}>{masteryLabels[h.old_mastery]} → {masteryLabels[h.new_mastery]} · {new Date(h.changed_at).toLocaleDateString('tr-TR')}</p>)}</div>}
 <div className="form-actions span-2"><button type="button" className="button secondary" onClick={()=>setSelected(false)}>Vazgeç</button><button className="button primary" disabled={busy||!state.authenticated}>Kaydet</button></div>
 </form></Modal>}
 </>;
}

function TopicPlacement({topics,selected,defaultExam,error,clearError}:{
 topics:Topic[];selected:Topic|null;defaultExam:Topic['exam'];error:string;clearError:()=>void;
}){
 const [exam,setExam]=useState<string>(selected?.exam??defaultExam);
 const [subject,setSubject]=useState(selected?.subject??'');
 const [parent,setParent]=useState(selected?.parent_id??'root');
 const subjects=[...new Set(topics.filter(t=>t.exam===exam).map(t=>t.subject))].sort((a,b)=>a.localeCompare(b,'tr'));
 const options=topicParentOptions(topics,exam,subject,selected?.id);
 const needsChoice=parent!=='root'&&!options.some(t=>t.id===parent);
 return <>
  <label>Sınav<select name="exam" value={exam} onChange={e=>{setExam(e.target.value);clearError()}}>
   <option>TYT</option><option>AYT</option>
  </select></label>
  <label>Ders<input name="subject" required maxLength={120} list="topic-subjects" value={subject}
   placeholder="Matematik" onChange={e=>{setSubject(e.target.value);clearError()}}/>
   {error&&<small className={styles.subjectError} role="alert">{error}</small>}
  </label>
  <datalist id="topic-subjects">{subjects.map(name=><option key={name} value={name}/>)}</datalist>
  <label className="span-2">Üst konu
   <select name="parent_id" required value={needsChoice?'':parent} onChange={e=>setParent(e.target.value)}>
    {needsChoice&&<option value="" disabled>Üst konuyu yeniden seç</option>}
    <option value="root">Ana konu</option>
    {options.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
   </select>
   {needsChoice&&<small className={styles.subjectError} role="status">Önceki üst konu bu derste kullanılamıyor. Ana konu veya uygun bir üst konu seç.</small>}
  </label>
 </>;
}

