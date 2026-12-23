import type {AppState, ExamRecord, Task} from './domain/types';
import {taskCompletion} from './progress';
import {secondsByDay} from './timing';
import {localDate} from './ui';

const TIMEZONE='Europe/Istanbul';
const DAY=/^\d{4}-\d{2}-\d{2}$/;
type ExamKind='TYT'|'AYT';
type Rate={done:number;total:number;remaining:number;rate_percent:number|null};

export type CoachingReportMetrics={
  schema_version:1;
  context:{timezone:string;current_cutoff:string;current_analysis_id:string|null;cutoff_local_date:string;
    previous_cutoff:string|null;previous_analysis_id:string|null;week_start:string;week_end:string};
  priority_summary:{high:Rate;all:Rate;completed_high_share_percent:number|null;
    by_subject:(Rate&{exam:Task['exam'];subject:string})[];
    overdue:{high:number;count:number;task_ids:string[]}};
  study:{start:string;end:string;total_seconds:number;duration_label:string;question_count:number;test_count:number};
  retrospective_changes:{metric:'high_priority_rate'|'all_task_rate'|'study_duration';previous:number;current:number;
    difference:number;unit:'percentage_points'|'seconds';evidence_ids:string[]}[];
  weekly_exam:{start:string;end:string;TYT:ExamSeries;AYT:ExamSeries};
  data_gaps:string[];
};
type ExamSeries={exams:{id:string;date:string;name:string;total_net:number|null;
  sections:{key:string;label:string;net:number;question_count:number|null}[]}[];warnings:string[]};

export type CoachingReportOptions={cutoff:string;start?:string;end?:string;previous?:CoachingReportMetrics|null;
  previousAnalysisId?:string|null;currentAnalysisId?:string|null};

function shiftDay(day:string,amount:number){
  const value=new Date(`${day}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+amount);
  return value.toISOString().slice(0,10);
}
function weekBounds(day:string){
  const weekday=new Date(`${day}T12:00:00Z`).getUTCDay();
  const start=shiftDay(day,-((weekday+6)%7));return {start,end:shiftDay(start,6)};
}
function rate(done:number,total:number):Rate{
  return {done,total,remaining:total-done,rate_percent:total?Math.round(done/total*1000)/10:null};
}
/** Round to the nearest minute, including values such as 44,817 s → 12 sa 27 dk. */
export function formatHoursMinutes(seconds:number){
  const minutes=Math.max(0,Math.round(seconds/60));
  const hours=Math.floor(minutes/60),rest=minutes%60;
  return hours?`${hours} sa ${rest} dk`:`${rest} dk`;
}
function localClock(timestamp:number){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:TIMEZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(timestamp);
  return `${parts.find(part=>part.type==='hour')?.value}:${parts.find(part=>part.type==='minute')?.value}`;
}
function sameElapsedWeekPosition(now:string,prior:string){
  const a=Date.parse(now),b=Date.parse(prior);
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<=b)return false;
  const currentDay=localDate(a,TIMEZONE),previousDay=localDate(b,TIMEZONE);
  const days=(Date.parse(`${currentDay}T12:00:00Z`)-Date.parse(`${previousDay}T12:00:00Z`))/86400000;
  return days>0&&days%7===0&&localClock(a)===localClock(b);
}
function priorityMetrics(tasks:Task[],weekStart:string,weekEnd:string,today:string){
  const cohort=tasks.filter(task=>task.plan_date>=weekStart&&task.plan_date<=weekEnd);
  const high=cohort.filter(task=>task.priority==='high');
  const completed=(rows:Task[])=>rows.filter(task=>taskCompletion(task)===1).length;
  const bySubject=new Map<string,{exam:Task['exam'];subject:string;items:Task[]}>();
  for(const task of high){
    const subject=task.subject??'Ders belirtilmedi',key=JSON.stringify([task.exam,subject]);
    const group=bySubject.get(key)??{exam:task.exam,subject,items:[]};group.items.push(task);bySubject.set(key,group);
  }
  const overdue=cohort.filter(task=>task.plan_date<today&&taskCompletion(task)<1);
  const completedHigh=completed(high),completedAll=completed(cohort);
  return {high:rate(completedHigh,high.length),all:rate(completedAll,cohort.length),
    completed_high_share_percent:completedAll?Math.round(completedHigh/completedAll*1000)/10:null,
    by_subject:[...bySubject.values()].map(group=>({...rate(completed(group.items),group.items.length),
      exam:group.exam,subject:group.subject})).sort((a,b)=>(a.exam??'').localeCompare(b.exam??'')||a.subject.localeCompare(b.subject,'tr')),
    overdue:{high:overdue.filter(task=>task.priority==='high').length,count:overdue.length,
      task_ids:overdue.map(task=>task.id).sort()}};
}
function foldKey(value:string){return value.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');}
function examSeries(exams:ExamRecord[],kind:ExamKind):ExamSeries{
  const selected=exams.filter(exam=>kind==='TYT'?exam.format_code==='TYT':exam.format_code==='AYT_SAYISAL')
    .sort((a,b)=>a.exam_date.localeCompare(b.exam_date)||a.id.localeCompare(b.id));
  const warnings:string[]=[];
  const rows=selected.map(exam=>{
    const sections=exam.results.filter(result=>Number.isFinite(result.net)).map(result=>{
      const format=exam.format_snapshot.sections.find(item=>item.key===result.section_key);
      return {key:result.section_key,label:format?.label??result.section_key,net:result.net,question_count:format?.question_count??null};
    });
    const indexed=new Map(sections.map(section=>[foldKey(section.key),section]));
    if(kind==='TYT'){
      const social=['tarih','cografya','felsefe','din'].map(key=>indexed.get(key));
      if(social.every(Boolean)){
        const total=social.reduce((sum,item)=>sum+item!.net,0),questions=social.reduce((sum,item)=>sum+(item!.question_count??0),0);
        const geography=indexed.get('cografya')!;
        if(questions>0&&total>=questions*.7&&geography.net<=0.5)
          warnings.push(`${exam.name}: Sosyal ${Math.round(total*100)/100} net görünürken Coğrafya ${geography.net} net; toplam sonuç alt ders eksiğini gizleyebilir.`);
      }
    }
    for(const section of sections){
      if(section.question_count!==null&&section.question_count>0&&section.net/section.question_count<.25
        &&!warnings.some(text=>text.includes(exam.name)&&text.includes(section.label)))
        warnings.push(`${exam.name}: ${section.label} ${section.net} / ${section.question_count} net; bu dersin yanlış ve boşlarını inceleyip açık konusuna haftalık planda yer ayır.`);
    }
    return {id:exam.id,date:exam.exam_date,name:exam.name,total_net:exam.total_net,sections};
  });
  return {exams:rows,warnings};
}

/** Uses only persisted task, study and exam records. It never mutates AppState. */
export function buildCoachingReportMetrics(state:AppState,options:CoachingReportOptions):CoachingReportMetrics{
  const cutoffMs=Date.parse(options.cutoff);
  if(!Number.isFinite(cutoffMs))throw new Error('Geçerli analiz kesim zamanı gerekli.');
  const today=localDate(cutoffMs,TIMEZONE),{start:weekStart,end:weekEnd}=weekBounds(today);
  const start=options.start??shiftDay(today,-13),end=options.end??today;
  if(!DAY.test(start)||!DAY.test(end)||start>end||end>today||!Number.isFinite(Date.parse(`${start}T12:00:00Z`))
    ||!Number.isFinite(Date.parse(`${end}T12:00:00Z`)))throw new Error('Geçerli ve geçmiş analiz dönemi gerekli.');
  const daily=secondsByDay(state,TIMEZONE,cutoffMs);
  const studySeconds=Object.entries(daily).filter(([date])=>date>=start&&date<=end).reduce((sum,[,value])=>sum+value,0);
  const practice=state.practice_entries.filter(entry=>entry.practice_date>=start&&entry.practice_date<=end);
  const currentPriority=priorityMetrics(state.tasks,weekStart,weekEnd,today);
  const weekExams=state.exams.filter(exam=>exam.exam_date>=weekStart&&exam.exam_date<=today);
  const previous=options.previous??null;
  const comparable=previous?.context.timezone===TIMEZONE&&sameElapsedWeekPosition(options.cutoff,previous.context.current_cutoff);
  const changes:CoachingReportMetrics['retrospective_changes']=[];
  if(comparable&&previous){
    const evidenceIds=[options.previousAnalysisId??`cutoff:${previous.context.current_cutoff}`,
      options.currentAnalysisId??`cutoff:${options.cutoff}`];
    const addRate=(metric:'high_priority_rate'|'all_task_rate',before:number|null,after:number|null)=>{
      if(before===null||after===null)return;
      changes.push({metric,previous:before,current:after,difference:Math.round((after-before)*10)/10,
        unit:'percentage_points',evidence_ids:evidenceIds});
    };
    addRate('high_priority_rate',previous.priority_summary.high.rate_percent,currentPriority.high.rate_percent);
    addRate('all_task_rate',previous.priority_summary.all.rate_percent,currentPriority.all.rate_percent);
    const currentDays=(Date.parse(`${end}T12:00:00Z`)-Date.parse(`${start}T12:00:00Z`))/86400000+1;
    const priorDays=(Date.parse(`${previous.study.end}T12:00:00Z`)-Date.parse(`${previous.study.start}T12:00:00Z`))/86400000+1;
    if(currentDays===priorDays)changes.push({metric:'study_duration',previous:previous.study.total_seconds,current:studySeconds,
      difference:studySeconds-previous.study.total_seconds,unit:'seconds',
      evidence_ids:evidenceIds});
  }
  const gaps:string[]=[];
  if(!previous)gaps.push('Önceki başarılı analiz bulunmadığından dönem değişimi hesaplanmadı.');
  else if(!comparable)gaps.push('Önceki analiz aynı hafta günü ve saatinde kesilmediğinden haftalık oranlar kıyaslanmadı.');
  if(weekExams.length===0)gaps.push('Bu hafta kayıtlı TYT veya AYT denemesi yok.');
  return {schema_version:1,context:{timezone:TIMEZONE,current_cutoff:options.cutoff,current_analysis_id:options.currentAnalysisId??null,
      cutoff_local_date:today,previous_cutoff:previous?.context.current_cutoff??null,
      previous_analysis_id:options.previousAnalysisId??null,week_start:weekStart,week_end:weekEnd},
    priority_summary:currentPriority,
    study:{start,end,total_seconds:studySeconds,duration_label:formatHoursMinutes(studySeconds),
      question_count:practice.reduce((sum,row)=>sum+row.question_count,0),
      test_count:practice.reduce((sum,row)=>sum+row.test_count,0)},
    retrospective_changes:changes,
    weekly_exam:{start:weekStart,end:weekEnd,TYT:examSeries(weekExams,'TYT'),AYT:examSeries(weekExams,'AYT')},
    data_gaps:gaps};
}
