import type {CoachSignal} from './coach-evidence';
import type {CoachFocus} from './coach-focus';
import type {CoachPlan,Preferences} from './coach-plan';
import type {CoachWeekData} from './coach-week';
import {normalizeSearchText} from './search-text';
import {duration,formatDay} from './ui';

export type CoachAnswer = {
  message:string;
  view:'daily'|'schedule'|'report'|'priorities';
  focus:CoachFocus;
  change? : Preferences & {minutes:number};
};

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
    return {...daily,message:days===null?'Hedeflerim bölümünden bir sınav tarihi belirleyebilirsin.':
      days<0?'Planlama tarihin geçmiş. Hedeflerim bölümünden güncelleyebilirsin.':
      days===0?'Belirlediğin sınav günü bugün.':'Belirlediğin sınav tarihine '+days+' gün kaldı. Bu tarih, Hedeflerim bölümündeki seçimine dayanıyor.'};
  }
  if(/haftam|bu hafta|kac gun calis|gecen hafta|son (yedi|7) gun|nasil (gid|ilerl)|ilerleme|karsilastir|performans/.test(text)){
    if(!week.activeDays&&!week.zeroDays)return {...report,message:'Son 7 günde henüz süre kaydın yok. '+week.feedback};
    return {...report,message:'Son 7 günde '+week.activeDays+' gün çalışman kaydedildi. Toplam süre '+duration(week.seconds)+
      (week.enabled.practice&&week.questions?' ve '+week.questions+' soru':'')+'. '+week.feedback};
  }
  if(/kac (saat|dk|dakika)|ne kadar calistim|surem|hedef|geride/.test(text) && minutes===null) {
    if(!plan.done && !plan.rest && week.days.at(-1)?.mark!=='zero')return {...report,message:'Bugün henüz süre kaydın yok.'+(plan.target?' Günlük hedefin '+duration(plan.target*60)+'.':'')};
    const left=plan.left===null||plan.target===0?'Bugün için süre hedefin yok.':plan.left?'Süre hedefine '+plan.left+' dakika kaldı.':'Süre hedefine ulaştın.';
    return {...report,message:'Bugün kaydedilen süre '+duration(plan.done)+'. '+(plan.rest?'Bugünü dinlenmeye ayırdın.':left)};
  }
  if(/yetis|yuk|ertele|tasi|denge|sarkti|sigmi/.test(text)&&week.enabled.tasks) {
    return {view:'schedule',focus:'workload',message:moves?
      'Önümüzdeki 7 gün için '+moves+' taşıma önerim var. Önce görevlerin yeni tarihlerini kontrol et. Onayladıkların taşınır.':
      'Şu an güvenle taşıyabileceğim görev bulamadım. Uzun bir görevini daha küçük adımlara ayırmayı deneyebilirsin.'};
  }
  const exam=/deneme|yanlis|boslar|sinav sonuc|netler/.test(text);
  const recall=/tekrar|hatirla/.test(text);
  if(exam && !week.enabled.results)return {...daily,message:'Sınav sonuçları modülün kapalı. Şu an planına ve çalışma sürelerine göre yardımcı olabilirim.'};
  if(minutes!==null||tired){
    if(plan.rest)return {...report,message:'Bugünü dinlenmeye ayırdın. Planına yeni bir oturum eklemeden haftanı gözden geçirebilirsin.'};
    if(plan.active)return {...daily,message:'Açık sayacın var. Yeni bir süre belirlemeden önce bu oturumu kontrol et.'};
    if(minutes!==null && (minutes<1 || minutes>360))return {...daily,message:'Süreni 1 ile 360 arasında tam dakika olarak yaz. Örneğin “40 dakikam var”.'};
    const time=minutes??Math.min(15,plan.available);
    if(!time)return {...report,message:'Ayırdığın süreyi tamamladın. Ara vermek için iyi bir an.'};
    return {...daily,change:{minutes:time,rhythm:tired?'light':plan.rhythm,focus:exam&&week.enabled.results&&week.enabled.yks?'exam':recall?'recall':plan.focus},
      message:tired?'Kısa bir ara ver. Hazır hissettiğinde en fazla 15 dakikalık tek bir adımla başla.':
        'Şu andan itibaren '+time+' net dakikaya göre planı yenileyebilirim. Molalar bu süreye dahil değil.'};
  }
  const scope=/\bayt\b/.test(text)?'AYT':/\btyt\b/.test(text)?'TYT':null;
  const course=plan.course;
  const review=plan.reviews.find(({topic})=>(!scope || topic.exam===scope) &&
    (!course || topic.exam===course.exam && topic.subject===(course.catalog_subject??course.name)));
  if(recall && review){
    const when=review.slot?.date??review.earliest;
    return {view:week.enabled.tasks?'schedule':'priorities',focus:'priorities',message:
      review.topic.name+' · '+review.topic.exam+' '+review.topic.subject+'. '+
      (review.slot?formatDay(when)+' için programında 20 dakika var.':'Tekrar aralığı '+formatDay(when)+' itibarıyla başlıyor.')+
      ' Kaynağı kapatıp ana fikri kendi sözlerinle anlat.'};
  }
  const compatible=signals.filter(s=>(!scope||s.exam===scope)&&(!exam||s.kind==='exam'||s.schoolResult)&&
    (!course||s.courseId===course.id||course.context==='yks'&&s.exam===course.exam&&s.subject===(course.catalog_subject??course.name)));
  const match=compatible.find(x=>[x.label,x.subject].some(name=>name.length>=3&&text.includes(normalizeSearchText(name))));
  if(match||exam||recall||/eksik|hangi (ders|konu)|oncelik|zorlan|zayif/.test(text)){
    const signal=match??compatible.find(item=>!recall||item.kind==='topic');
    const message=signal?[signal.label,signal.evidence,signal.advice].join(' · '):
      'Bu konuda öncelik belirlemek için yeterli kayıt bulamadım. Bir sonraki çalışmanda hangi adımda takıldığını işaretle.';
    return {view:'priorities',focus:exam?'results':'priorities',message};
  }
  if(/bugun|simdi|basla|ne (yap|calis)|nereden|sirada|devam|plan/.test(text)) {
    if(plan.rest)return {...report,message:'Bugün dinlenme günün. Haftayı gözden geçirip yarına hazırlanabilirsin.'};
    if(plan.active)return {...daily,message:'Önce açık oturumuna dön. Süreyi kaydettiğinde önerilerini güncellerim.'};
    return {...daily,message:next?next.minutes+' dk · '+next.title+'. '+next.reason+' '+next.steps[0]:
      'Şu an için ek çalışma önermiyorum. İstersen bugüne ayırabileceğin süreyi güncelle.'};
  }
  return {...daily,message:'Bu soruyu kayıtlarından yanıtlayamadım. Bugünkü planını, son haftanı, süreni veya zorlandığın bir dersi sorabilirsin.'};
}
