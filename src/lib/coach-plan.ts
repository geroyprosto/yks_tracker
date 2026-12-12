import type {AppState, StudyType, Task} from './domain/types';
import type {CoachSignal} from './coach-evidence';
import {coachBalance, type BalanceDay} from './coach-balance';
import {studyTaskOptions} from './next-study';
import {secondsByDay} from './timing';
import {weekOf} from './task-week';
import {topicReviewPlan} from './topic-reviews';
import {indexTopicMap} from './topic-map';
import {isRetainedTask} from './task-lifetime';
import {formatDay,localDate} from './ui';

export const rhythms = {light:'Hafif', normal:'Normal', deep:'Yoğun'};
export const intentions = {balance:'Dengeli', finish:'Görev bitir', recall:'Tekrar yap', exam:'Yanlışları incele'};
export type Preferences = {rhythm:keyof typeof rhythms; focus:keyof typeof intentions};
export const defaults:Preferences = {rhythm:'normal',focus:'balance'};
export type CheckIn = Preferences & {day:string; minutes:number; baseline:number; courseId?:string};
export type CoachBlock = {
  key:string; title:string; type:StudyType; minutes:number; reason:string; steps:string[];
  subject:string|null; exam:Task['exam']; topicId?:string; courseId?:string; task?:Task;
};
export function parsePreferences(raw:string|null):Preferences|null {
  if(!raw) return null;
  try {
    const data=JSON.parse(raw);
    return typeof data?.rhythm==='string' && Object.hasOwn(rhythms,data.rhythm)
      && typeof data.focus==='string' && Object.hasOwn(intentions,data.focus)
      ? {rhythm:data.rhythm,focus:data.focus} : null;
  } catch {return null;}
}

function stepsFor(type:StudyType):string[] {
  switch(type){
    case 'Yanlış analizi': return ['Bir yanlış veya boş soruyu çözüme bakmadan yeniden dene.', 'Nerede takıldığını yaz ve benzer bir soruyla kontrol et.'];
    case 'Tekrar': case 'Aralıklı tekrar': case 'Hızlı gözden geçirme':
      return ['Kaynağı kapatıp hatırladıklarını yaz.', 'Notlarınla karşılaştır ve atladığın noktayı işaretle.'];
    case 'Konu anlatımı': return ['Bir alt başlık seç ve örnekteki adımları incele.', 'Kaynağı kapatıp aynı örneği kendi sözlerinle açıkla.'];
    default: return ['Bir örneği yardımsız çözmeyi dene.', 'Çözümü kontrol et ve zorlandığın ilk adımı not et.'];
  }
}

export function signalBlock(signal:CoachSignal, minutes:number):CoachBlock {
  const type = signal.kind==='exam'?'Yanlış analizi':signal.kind==='course'?'Soru çözümü':'Tekrar';
  return {key:signal.key, title:signal.label+' · '+type, type, minutes, reason:signal.evidence,
    steps:[signal.advice,signal.kind==='exam'?'Benzer bir soruyu yardımsız çözerek yöntemini kontrol et.':stepsFor(type)[1]],subject:signal.subject,exam:signal.exam,topicId:signal.topicId,courseId:signal.courseId};
}
export function blockCourse(state:AppState, block:CoachBlock) {
  return block.courseId ?? (block.exam ? state.education?.courses.find(c=>c.context==='yks'&&!c.archived
    && c.exam===block.exam && c.catalog_subject===block.subject)?.id : null) ?? null;
}
function sameWork(state:AppState,block:CoachBlock,work:Pick<Task,'title'|'subject'|'course_id'>) {
  if(work.title!==shorten(block.title)) return false;
  const course=blockCourse(state,block);
  if(course && work.course_id)return work.course_id===course;
  return work.subject===block.subject || Boolean(block.exam && work.subject===block.exam+' '+block.subject);
}

export function completedToday(state:AppState,block:CoachBlock,today:string) {
  return state.sessions.some(s=>s.status==='finished' && s.finished_at && s.accumulated_seconds>0 &&
    sameWork(state,block,s) && localDate(Date.parse(s.finished_at),state.settings?.timezone)===today)
    || state.tasks.some(t=>t.progress===1 && t.plan_date===today && t.exam===block.exam && sameWork(state,block,t));
}

export function blockTask(state:AppState,block:CoachBlock,today:string) {
  if(state.education?.profile?.modules.tasks===false) return undefined;
  return state.tasks.find(t=> t.progress<1 && (block.key.startsWith('course:') && t.course_id===block.courseId && t.plan_date<=today ||
    block.topicId && t.topic_id===block.topicId
    || t.exam===block.exam && sameWork(state,block,t)) && isRetainedTask(t,today));
}
function shorten(value:string) {return value.slice(0,240).replace(/[\uD800-\uDBFF]$/,'');}

export function blockFields(state:AppState, block:CoachBlock) {
  return {title:shorten(block.title),topic_id:block.topicId??null,course_id:blockCourse(state,block),
    subject:block.subject,study_type:block.type};
}

export function focusCourses(state:AppState){
  const profile=state.education?.profile;
  if(!profile)return [];
  const term=state.education?.terms.find(t=>!t.archived && t.id===profile.active_term_id);
  return (state.education?.courses??[]).filter(course=>!course.archived && (course.context==='yks'?
    profile.yks_goal:term && course.term_id===term.id))
    .sort((a,b)=>(a.exam??'').localeCompare(b.exam??'')||a.name.localeCompare(b.name,'tr'));
}

function typicalFocus(state:AppState,now:number){
  const list=state.sessions.filter(s=>s.status==='finished' && s.finished_at && Date.parse(s.finished_at)<=now &&
    Date.parse(s.finished_at)>now-28*86400000 && s.accumulated_seconds>=300 && s.accumulated_seconds<=3*3600)
    .map(s=>s.accumulated_seconds/60).sort((a,b)=>a-b);
  if(list.length<3) return null;
  const median=(list[Math.floor((list.length-1)/2)]+list[Math.floor(list.length/2)])/2;
  return {count:list.length,minutes:Math.min(50,Math.max(10,5*Math.round(median/5)))};
}

export function coachPlan(state:AppState,today:string,now:number,preferences:Preferences,check:CheckIn|null,
                          signals:CoachSignal[],skip:readonly string[]=[]) {
  const profile=state.education?.profile;
  const yks=profile?.yks_goal!==false;
  const done=secondsByDay(state,state.settings?.timezone,now)[today]??0;
  const target=weekOf(today,today,state)?.selectedDay.target??null;
  const left=target===null?null:Math.max(0,Math.ceil(target-done/60));
  const rest=state.day_marks.some(m=>m.mark_date===today && m.kind==='rest');
  const active=state.sessions.find(s=>s.status!=='finished');
  const checkIn=check?.day===today?check:null;
  const {rhythm,focus}=checkIn??preferences;
  const course=checkIn?.courseId?focusCourses(state).find(c=>c.id===checkIn.courseId):undefined;
  const available=rest?0:checkIn?Math.max(0,checkIn.minutes-Math.floor(Math.max(0,done-checkIn.baseline)/60)):Math.min(60,left??30);
  const typical=profile?.modules.timer===false?null:typicalFocus(state,now);
  const limit=rhythm==='light'?15:rhythm==='deep'?50:typical?.minutes??30;
  const examDate=yks?state.settings?.exam_date:null;
  const daysLeft=examDate?Math.round((Date.parse(examDate)-Date.parse(today))/86400000):null;
  const candidates:CoachBlock[]=[];
  const remainingMinutes=checkIn?Math.min(available,left??available):left;
  const balance=coachBalance(state,today,remainingMinutes);
  const limits=new Map(balance.days.map(day=>[day.date,day.rest || day.unknown || day.date===today && active ?
    0 : Math.max(0,(day.capacity??0)-day.minutes)]));
  const reviews=yks?topicReviewPlan(state,today,indexTopicMap(state.topics).visibleTopics,limits).suggestions:[];
  const blocks:CoachBlock[]=[];
  const info={done,left,target,rest,active,available,typical,limit,rhythm,focus,daysLeft,checkIn,reviews,blocks,course,balance,remainingMinutes};
  if(!available || active || !state.configured || !state.authenticated) return info;
  const options=studyTaskOptions(state,today,Math.min(limit,available));
  for(const {task,expires,estimate,nextStep} of options){
    const reason=expires?'Yüksek öncelikli görev önceki günden kaldı.':task.priority==='high'?'Bugün için yüksek öncelik verdin.':
      task.progress>0?'Başladığın görevi kaldığın yerden sürdürebilirsin.':'Bugünkü görev listende yer alıyor.';
    candidates.push({key:'task:'+task.id,title:task.title,subject:task.subject,exam:task.exam,task,
      topicId:task.topic_id??undefined,courseId:task.course_id??undefined,type:task.study_type,minutes:estimate??limit,
      reason,steps:nextStep?[nextStep]:stepsFor(task.study_type)});
  }
  for(const review of reviews) if(review.earliest<=today) candidates.push(reviewBlock(review));
  const later=new Set(reviews.filter(r=>r.earliest>today).map(r=>r.topic.id));
  for(const signal of signals) {
    if(signal.topicId && later.has(signal.topicId)) continue;
    candidates.push(signalBlock(signal,limit));
  }
  const score=(item:CoachBlock)=>{
    if(item.task && item.task.plan_date<today) return 100;
    if(focus==='finish' && item.task) return 80;
    if(focus==='exam' && item.type==='Yanlış analizi' || focus==='recall' && (item.type==='Tekrar'||item.type==='Aralıklı tekrar')) return 80;
    if(item.task?.priority==='high') return 70;
    if(daysLeft!==null && daysLeft>=0 && daysLeft<=14 && (item.type==='Tekrar'||item.type==='Yanlış analizi')) return 60;
    return item.task?50:0;
  };
  const excluded=new Set(skip);
  let remaining=available;
  for(const candidate of candidates.sort((a,b)=>score(b)-score(a))){
    if(!remaining || blocks.length>=5) break;
    if(course && blockCourse(state,candidate)!==course.id)continue;
    if(excluded.has(candidate.key) || !candidate.task && (blockTask(state,candidate,today) ||
      completedToday(state,candidate,today))) continue;
    const minutes=Math.min(limit,remaining,candidate.minutes);
    blocks.push({...candidate,minutes});
    remaining-=minutes;
    excluded.add(candidate.key);
  }
  const hasRelated=course?candidates.some(c=>blockCourse(state,c)===course.id):candidates.length>0;
  if(!blocks.length && !skip.includes('starter') && !hasRelated && (course || !signals.length)){
    const chosen=course??focusCourses(state).find(c=>c.context==='school');
    const type=focus==='recall'?'Tekrar':'Soru çözümü';
    const starter:CoachBlock={key:'starter',title:chosen?[chosen.exam,chosen.name,type].filter(Boolean).join(' · '):'Bir konuyu kendin dene',
      subject:chosen?.catalog_subject??chosen?.name??null,exam:chosen?.exam??null,courseId:chosen?.id,
      minutes:Math.min(15,limit,available),reason:course?'Bu derse odaklanmayı seçtin.':chosen?'Bu ders aktif döneminde.':'Bugün için açık bir öncelik bulamadım. Bildiğin bir konuyla başlayabilirsin.',
      steps:stepsFor(type),type};
    if(!blockTask(state,starter,today) && !state.sessions.some(s=>s.title===shorten(starter.title) && s.finished_at &&
      localDate(Date.parse(s.finished_at),state.settings?.timezone)===today) && !state.tasks.some(t=>t.plan_date===today && t.progress===1 && (!course || t.course_id===course.id))) blocks.push(starter);
  }
  return info;
}
export type CoachPlan = ReturnType<typeof coachPlan>;

export function reviewBlock(item:CoachPlan['reviews'][number]):CoachBlock {
  const {topic}=item;
  return {key:'topic:'+topic.id,topicId:topic.id,title:topic.name+' · Tekrar',subject:topic.subject,exam:topic.exam,
    type:'Tekrar',minutes:20,reason:item.reason==='bookmark'?'Bu konuyu tekrar için işaretledin.':
      formatDay(item.earliest,{day:'numeric',month:'long'})+' itibarıyla tekrar aralığına girdin.',steps:stepsFor('Tekrar')};
}

/** A preview never uses space freed by another, not-yet-confirmed change. */
export function weeklyAdditions(state:AppState,today:string,plan:CoachPlan,days:BalanceDay[],signals:CoachSignal[]){
  const result:{date:string;block:CoachBlock}[]=[];
  const free=days.map(day=>day.rest || day.unknown || day.capacity===null || day.date===today && plan.active ? 0 :
    Math.max(0,day.capacity-day.minutes));
  const topics=new Set(plan.reviews.map(item=>item.topic.id));
  const reserve=(block:CoachBlock,fixedDate?:string)=>{
    if(result.length>=5 || result.some(item=>item.block.key===block.key) || blockTask(state,block,today)
      || completedToday(state,block,today) || state.tasks.some(t=>t.plan_date>=today && sameWork(state,block,t))) return;
    const slot=days.findIndex((day,i)=>(!fixedDate || day.date===fixedDate) && free[i]>=block.minutes &&
      !result.some(item=>item.date===day.date));
    if(slot<0)return;
    result.push({date:days[slot].date,block});
  };
  for(const item of plan.reviews) if(item.slot) reserve(reviewBlock(item),item.slot.date);
  for(const signal of signals) if(!signal.topicId || !topics.has(signal.topicId)) reserve(signalBlock(signal,Math.min(25,plan.limit)));
  return result.sort((a,b)=>a.date.localeCompare(b.date));
}
