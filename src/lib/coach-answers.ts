import type {CoachSignal} from './coach-evidence';
import type {CoachFocus} from './coach-focus';
import type {CoachPlan,Preferences} from './coach-plan';
import type {CoachWeekData} from './coach-week';
import {normalizeSearchText} from './search-text';
import {duration,formatDay} from './ui';

export type CoachAnswer = {
  message:string;
  detail?:string;
  advice?:string;
  metrics?:{label:string; value:string}[];
  view:'daily'|'schedule'|'report'|'priorities';
  focus:CoachFocus;
  change? : Preferences & {minutes:number};
};

function studyTime(seconds:number){
  return seconds>0 && seconds<60 ? seconds+' sn' : duration(seconds);
}

function weeklyAnswer(week:CoachWeekData):CoachAnswer {
  const metrics:NonNullable<CoachAnswer['metrics']>=[];
  const hasTime=week.activeDays>0 || week.zeroDays>0;
  if(hasTime){
    metrics.push({label:'Net süre',value:studyTime(week.seconds)});
    if(week.activeDays)metrics.push({label:'Aktif gün',value:String(week.activeDays)});
  }
  if(week.enabled.practice){
    if(week.questions)metrics.push({label:'Soru',value:week.questions.toLocaleString('tr-TR')});
    if(week.tests)metrics.push({label:'Test',value:week.tests.toLocaleString('tr-TR')});
  }
  return {view:'report',focus:'progress',metrics,advice:week.nextStep,
    message:hasTime?'Son 7 gün':'Son 7 günde henüz süre kaydın yok.'};
}

function availableTime(query:string){
  const hour=query.match(/\b(\d+)\s*(bucuk\s*)?(?:saat\w*|sa)\b/);
  const minutes=query.match(/\b(\d+)\s*(?:dakika\w*|dk\w*|dak)\b/);
  const half=/\b(yarim|bucuk)\s*saat/.test(query);
  const one=/\bbir\s+(?:bucuk\s+)?saat/.test(query);
  if(!hour && !minutes && !half && !one)return null;
  if(/-\s*\d|\d[.,]\d/.test(query))return -1;
  return Number(hour?.[1]??(one?1:0))*60 + (half?30:0) + Number(minutes?.[1]??0);
}

/** Local questions use only the current plan, the visible evidence and the weekly aggregates. */
export function answerCoach(question:string,plan:CoachPlan,week:CoachWeekData,signals:CoachSignal[],moves:number):CoachAnswer {
  const text=normalizeSearchText(question);
  const minutes=availableTime(text);
  const tired=/yorgun|enerjim (az|yok|dusuk)|isteksiz|baslayam|motivasyon|hafif|odaklanam/.test(text);
  const next=plan.blocks[0];
  const daily={view:'daily',focus:'priorities'} as const;
  const report={view:'report',focus:'progress'} as const;
  if(/kac gun kaldi|sinav tarihi|sinava (kac gun|kalan|ne kadar)|yks.?.? (kac gun|ne kadar)/.test(text) && week.enabled.yks) {
    const days=plan.daysLeft;
    if(days===null)return {...daily,message:'Henüz sınav tarihi seçmedin.',advice:'Hedeflerim bölümünden bir tarih belirleyebilirsin.'};
    if(days<0)return {...daily,message:'Seçtiğin sınav tarihi geçti.',advice:'Tarihi Hedeflerim bölümünden güncelleyebilirsin.'};
    return {...daily,message:days===0?'Seçtiğin sınav günü bugün.':'Seçtiğin sınav tarihine '+days+' gün kaldı.'};
  }
  if(/haftam|bu hafta|kac gun calis|gecen hafta|son (yedi|7) gun|nasil (gid|ilerl)|ilerleme|karsilastir|performans/.test(text)){
    return weeklyAnswer(week);
  }
  if(/kac (saat|dk|dakika)|ne kadar calistim|surem|hedef|geride/.test(text) && minutes===null) {
    if(!plan.done && !plan.rest && week.days.at(-1)?.mark!=='zero')return {...report,message:'Bugün henüz süre kaydın yok.',detail:plan.target?'Günlük hedefin '+duration(plan.target*60)+'.':undefined};
    const left=plan.left===null||plan.target===0?'Bugün için süre hedefin yok.':plan.left?'Süre hedefine '+plan.left+' dakika kaldı.':'Süre hedefine ulaştın.';
    return {...report,message:'Bugün '+studyTime(plan.done)+' kaydettin.',detail:plan.rest?'Bugünü dinlenmeye ayırdın.':left};
  }
  if(/yetis|yuk|ertele|tasi|denge|sarkti|sigmi/.test(text)&&week.enabled.tasks) {
    return {view:'schedule',focus:'workload',message:moves?
      'Önümüzdeki 7 gün için '+moves+' taşıma önerim var.':
      'Şimdilik taşıyabileceğin bir görev yok.',
      advice:moves?'Yeni tarihleri incele. Sadece onayladığın görevler taşınır.':'Uzun bir görevi daha küçük adımlara bölmeyi dene.'};
  }
  const exam=/deneme|yanlis|boslar|sinav sonuc|netler/.test(text);
  const recall=/tekrar|hatirla/.test(text);
  if(exam && !week.enabled.results)return {...daily,message:'Sınav sonuçları kapalı.',detail:'Planına ve çalışma sürelerine göre öneri verebilirim.'};
  if(minutes!==null||tired){
    if(plan.rest)return {...report,message:'Bugünü dinlenmeye ayırdın.',advice:'İstersen haftanı gözden geçirebilirsin.'};
    if(plan.active)return {...daily,message:'Sayacın hâlâ açık.',advice:'Yeni bir süre seçmeden önce açık oturumunu kontrol et.'};
    if(minutes!==null && (minutes<1 || minutes>360))return {...daily,message:'1 ile 360 arasında tam dakika yaz.',detail:'Örneğin “40 dakikam var” diyebilirsin.'};
    const time=minutes??Math.min(15,plan.available);
    if(!time)return {...report,message:'Ayırdığın süreyi tamamladın.',advice:'Şimdi ara verebilirsin.'};
    return {...daily,change:{minutes:time,rhythm:tired?'light':plan.rhythm,focus:exam&&week.enabled.results&&week.enabled.yks?'exam':recall?'recall':plan.focus},
      message:tired?'Önce kısa bir mola ver.':'Planını '+time+' dakikaya göre düzenleyebilirim.',
      advice:tired?'Hazır olduğunda '+Math.min(15,time)+' dakikalık tek bir adımla başla.':'Molalar çalışma sürene dahil değil.'};
  }
  const scope=/\bayt\b/.test(text)?'AYT':/\btyt\b/.test(text)?'TYT':null;
  const course=plan.course;
  const review=plan.reviews.find(({topic})=>(!scope || topic.exam===scope) &&
    (!course || topic.exam===course.exam && topic.subject===(course.catalog_subject??course.name)));
  if(recall && review){
    const when=review.slot?.date??review.earliest;
    return {view:week.enabled.tasks?'schedule':'priorities',focus:'priorities',message:
      review.topic.name+' · '+review.topic.exam+' '+review.topic.subject,
      detail:review.slot?formatDay(when)+' günü 20 dakikan var.':'Tekrar aralığın '+formatDay(when)+' günü başlıyor.',
      advice:'Kaynağı kapatıp ana fikri kendi sözlerinle anlat.'};
  }
  const compatible=signals.filter(s=>(!scope||s.exam===scope)&&(!exam||s.kind==='exam'||s.schoolResult)&&
    (!course||s.courseId===course.id||course.context==='yks'&&s.exam===course.exam&&s.subject===(course.catalog_subject??course.name)));
  const match=compatible.find(x=>[x.label,x.subject].some(name=>name.length>=3&&text.includes(normalizeSearchText(name))));
  if(match||exam||recall||/eksik|hangi (ders|konu)|oncelik|zorlan|zayif/.test(text)){
    const signal=match??compatible.find(item=>!recall||item.kind==='topic');
    return {view:'priorities',focus:exam?'results':'priorities',
      message:signal?.label??'Bu konuda henüz yeterli kaydın yok.',detail:signal?.evidence,
      advice:signal?.advice??'Bir sonraki çalışmanda hangi adımda takıldığını işaretle.'};
  }
  if(/bugun|simdi|basla|ne (yap|calis)|nereden|sirada|devam|plan/.test(text)) {
    if(plan.rest)return {...report,message:'Bugün dinlenme günün.',advice:'İstersen haftanı gözden geçirebilirsin.'};
    if(plan.active)return {...daily,message:'Önce açık oturumuna dön.',detail:'Süreyi kaydettiğinde önerilerini güncellerim.'};
    if(next)return {...daily,message:next.title+' · '+next.minutes+' dk',detail:next.reason,advice:next.steps[0]};
    return {...daily,message:'Şu an ek çalışma önermiyorum.',advice:'İstersen bugüne ayırabileceğin süreyi güncelle.'};
  }
  return {...daily,message:'Bu soruyu kayıtlarından yanıtlayamadım.',advice:'Planını, haftalık ilerlemeni veya zorlandığın bir dersi sorabilirsin.'};
}
