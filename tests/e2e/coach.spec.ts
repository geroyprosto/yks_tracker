import {expect,test,type Page} from '@playwright/test';
import {emptyState,type AppState} from '../../src/lib/domain/types';
import {previewExams} from '../../src/lib/exam-preview';

const today='2026-12-12';
const now=today+'T12:00:00Z';
const [sample]=previewExams(today,now,'synthetic-');
function fixture():AppState{
  return {...emptyState(true),authenticated:true,server_now:now,offlineOwner:'11111111-1111-4111-8111-111111111111',
    settings:{display_name:'Öğrenci',exam_year:2027,exam_date:'2027-05-01',target_rank:5000,timezone:'Europe/Istanbul',
      weekday_targets:Array(7).fill(90),daily_target_minutes:90,task_share:0.7,
      difficulty_factors:{easy:1,medium:1.25,hard:1.5},theme:'white',appearance:'light',reduced_motion:true,simple_view:false,revision:1},
    exams:[{...sample,id:'relevant',notes:'Özel not',exam_date:'2026-12-08',total_net:null,total_net_source:null,
      results:[{section_key:'matematik',correct:30,wrong:7,blank:3,net:28.25}]},
      {...sample,id:'newer',format_code:'BRANCH',exam_date:today,results:[],total_net:null,total_net_source:null}],
    topics:[{id:'22222222-2222-4222-8222-222222222222',exam:'AYT',name:'Türev',subject:'Matematik',parent_id:null,mastery:2,
      review_requested:true,notes:'Özel konu notu',source:'',next_step:'',revision:1,updated_at:now}]};
}
async function open(page:Page,state:AppState){
  const requests:Record<string,unknown>[]=[];
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state',route=>route.fulfill({json:state}));
  await page.route('**/api/realtime?*',route=>route.fulfill({json:{enabled:false}}));
  await page.route('**/api/classroom/session',route=>route.fulfill({json:{account:null}}));
  await page.route('**/api/calendar/today',route=>route.fulfill({json:{connected:false,date:today,timezone:'Europe/Istanbul',events:[],refreshedAt:now}}));
  await page.route('**/api/analysis',route=>{
    if(route.request().method()==='POST')requests.push(route.request().postDataJSON());
    return route.fulfill({json:{ok:true,configured:true,model:'synthetic',reports:[],limits:{monthly_requests:4,monthly_usd:2},used:{requests:0,estimated_cost_usd:0}}});
  });
  await page.route('**/api/command',route=>{
    requests.push(route.request().postDataJSON());
    return route.fulfill({status:400,json:{ok:false}});
  });
  await page.goto('/');
  await page.getByRole('button',{name:/Bugün 60 dakikada ne yapabilirim/}).click();
  await expect(page.getByRole('heading',{name:'Koçum',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Sıradaki çalışma'})).toBeVisible();
  return requests;
}

for(const appearance of ['light','dark'] as const)test('coach navigation and plan editor across screen sizes in '+appearance+' mode',async({page})=>{
  const state=fixture();
  state.settings={...state.settings!,appearance,theme:appearance==='dark'?'ocean':'white'};
  await page.setViewportSize({width:390,height:844});
  const requests=await open(page,state);
  const panel=page.getByRole('region',{name:'Sıradaki çalışma'});
  await expect(panel.getByRole('button',{name:/dk başla/})).toBeInViewport({ratio:1});
  await panel.getByRole('button',{name:'Planı düzenle'}).click();
  const form=page.getByRole('form',{name:'Planı düzenle'});
  await expect(form).toBeFocused();
  await expect(form.getByLabel('Ayırabileceğim dakika')).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Ayırabileceğim dakika')).toBeFocused();
  const tabs=page.getByRole('group',{name:'Koçluk bölümleri'});
  for(const section of ['Bugünkü planım','7 günlük plan','Haftalık özet','Koça sor']){
    const tab=tabs.getByRole('button',{name:section,exact:true});
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed','true');
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:844});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth),section+' at '+width+'px').toBeLessThanOrEqual(width);
    }
  }
  expect(requests).toHaveLength(0);
});

test('the larger reading size stays on this device across coach tabs and reloads',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const requests=await open(page,fixture());
  const toggle=page.getByRole('button',{name:'Büyük yazı',exact:true});
  const session=page.getByRole('region',{name:'Sıradaki çalışma'});
  const steps=session.getByRole('button',{name:'Çalışma adımları',exact:true});
  const step=session.locator('ol li').first();
  const showSteps=async()=>{
    await expect(steps).toHaveAttribute('aria-expanded','false');
    await expect(step).toBeHidden();
    await steps.click();
    await expect(steps).toHaveAttribute('aria-expanded','true');
    await expect(step).toBeVisible();
  };
  const fontSize=()=>step.evaluate(node=>parseFloat(getComputedStyle(node).fontSize));
  await showSteps();
  const standard=await fontSize();
  expect(standard).toBeGreaterThanOrEqual(17);
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  expect(await fontSize()).toBeGreaterThan(standard+2);
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await showSteps();
  expect(await fontSize()).toBeGreaterThan(standard+2);
  const sections=page.getByRole('group',{name:'Koçluk bölümleri'});
  for(const name of ['7 günlük plan','Haftalık özet','Koça sor','Bugünkü planım']){
    const tab=sections.getByRole('button',{name,exact:true});
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed','true');
    for(const width of [320,360,390,768,1024,1390]){
      await page.setViewportSize({width,height:844});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth),name+' at '+width+'px').toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await toggle.click();
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await showSteps();
  expect(await fontSize()).toBe(standard);
  expect(requests).toHaveLength(0);
});

const coachThemes=(['light','dark'] as const).flatMap(appearance=>
  (['ocean','rose','plum','pastel',appearance==='light'?'white':'black'] as const).map(theme=>({theme,appearance})));

for(const {theme,appearance} of coachThemes)test(theme+' coach distinguishes navigation, goals and plan choices in '+appearance,async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.emulateMedia({reducedMotion:'no-preference'});
  // Fixed themes must keep their own base even when the saved mode is the opposite.
  const savedMode=theme==='white'?'dark':theme==='black'?'light':appearance;
  await page.addInitScript(({theme,savedMode})=>{
    localStorage.setItem('yksim-theme',theme);
    localStorage.setItem('yksim-appearance',savedMode);
  },{theme,savedMode});
  const state=fixture();
  state.settings={...state.settings!,theme,appearance:savedMode,reduced_motion:false};
  const requests=await open(page,state);
  await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  await expect(page.locator('html')).toHaveAttribute('data-appearance',appearance);
  const plan=page.getByRole('button',{name:'Bugünkü planım',exact:true});
  const goal=page.getByRole('region',{name:'Günlük hedef'});
  const selected=page.getByRole('button',{name:'60 dk',exact:true});
  const shorter=page.getByRole('button',{name:'30 dk',exact:true});
  const palette=await Promise.all([
    plan.evaluate(el=>getComputedStyle(el).backgroundColor),
    goal.locator('strong').first().evaluate(el=>getComputedStyle(el).color),
    selected.evaluate(el=>getComputedStyle(el).backgroundColor),
  ]);
  expect(new Set(palette).size).toBe(3);
  const initial=await shorter.evaluate(el=>getComputedStyle(el).backgroundColor);
  await shorter.hover();
  await expect.poll(()=>shorter.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(initial);
  await expect(shorter).toHaveAttribute('aria-pressed','false');
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>shorter.evaluate(el=>getComputedStyle(el).translate)).not.toBe('none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(shorter).toHaveCSS('translate','none');
  await shorter.click();
  await expect(shorter).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Ayırabileceğim dakika')).toHaveValue('30');
  await page.keyboard.press('Tab');
  const next=page.getByRole('button',{name:'45 dk',exact:true});
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS('outline-style','solid');

  const tempo=page.getByRole('group',{name:'Tempo',exact:true});
  let previous=1;
  for(const name of ['Hafif','Normal','Yoğun']){
    const choice=tempo.getByRole('button',{name,exact:true});
    await choice.click();
    await expect(tempo.getByRole('button',{pressed:true})).toHaveAccessibleName(name);
    const {fill,contrast}=await choice.evaluate(button=>{
      const ctx=document.createElement('canvas').getContext('2d')!;
      const luminance=(color:string)=>{
        ctx.fillStyle=color;
        ctx.fillRect(0,0,1,1);
        const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,value=>value/255)
          .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
        return .2126*r+.7152*g+.0722*b;
      };
      const style=getComputedStyle(button);
      const fill=luminance(style.backgroundColor),text=luminance(style.color);
      return {fill,contrast:(Math.max(fill,text)+.05)/(Math.min(fill,text)+.05)};
    });
    expect(fill,name).toBeLessThan(previous);
    expect(contrast,name).toBeGreaterThanOrEqual(4.5);
    previous=fill;
  }
  await expect(shorter).toHaveAttribute('aria-pressed','true');
  expect(requests).toHaveLength(0);
});

test('selecting a study block changes the preview without starting a timer or editing the tasks',async({page})=>{
  const state=fixture();
  const exam:AppState['tasks'][number]={
    id:'33333333-3333-4333-8333-333333333333',title:'TYT denemesi | Kesintisiz · 165 dk',plan_date:today,
    exam:'TYT',subject:null,topic_id:null,resource:'',completion_criteria:'',planned_minutes:165,
    difficulty:'medium',progress:0,weight_override:null,priority:'high',position:0,notes:'',
    study_type:'Soru çözümü',steps:[],revision:1,created_at:now,updated_at:now,
  };
  state.tasks=[exam,{...exam,id:'44444444-4444-4444-8444-444444444444',title:'Paragraf soruları',
    subject:'Türkçe',priority:'normal',planned_minutes:15,position:1}];
  state.exams=[];
  state.topics=[];
  const requests=await open(page,state);
  const session=page.getByRole('region',{name:'Sıradaki çalışma'});
  const flow=page.getByRole('region',{name:'Sonraki adımlar'});
  const blocks=flow.locator('button[aria-pressed]');
  await expect(blocks).toHaveCount(2);
  await expect(blocks.first()).toHaveAttribute('aria-pressed','true');
  await expect(blocks.first()).toContainText('30 dk');
  await expect(flow).not.toContainText('165 dk',{useInnerText:true});
  await expect(session.getByRole('heading',{name:/TYT denemesi/})).toBeVisible();
  await expect(session.getByRole('button',{name:'30 dk başla',exact:true})).toBeVisible();
  await expect(session).not.toContainText('165 dk',{useInnerText:true});
  await session.getByRole('button',{name:'Çalışma adımları',exact:true}).click();
  await expect(session).toContainText('165 dk',{useInnerText:true});

  await blocks.nth(1).click();
  await expect(blocks.first()).toHaveAttribute('aria-pressed','false');
  await expect(blocks.nth(1)).toHaveAttribute('aria-pressed','true');
  await expect(session.getByRole('heading',{name:'Paragraf soruları',exact:true})).toBeVisible();
  await expect(session.getByRole('button',{name:'15 dk başla',exact:true})).toBeVisible();
  await expect(session).not.toContainText('165 dk',{useInnerText:true});
  await blocks.first().click();
  await expect(blocks.first()).toHaveAttribute('aria-pressed','true');
  await expect(blocks.nth(1)).toHaveAttribute('aria-pressed','false');
  await expect(session.getByRole('heading',{name:/TYT denemesi/})).toBeVisible();
  await expect(session.getByRole('button',{name:'30 dk başla',exact:true})).toBeVisible();
  expect(requests).toHaveLength(0);

  await blocks.nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(blocks.nth(1)).toHaveAttribute('aria-pressed','true');
  expect(requests).toHaveLength(0);
  await session.getByRole('button',{name:'15 dk başla',exact:true}).click();
  await expect.poll(()=>requests.length).toBe(1);
  expect(requests[0]).toMatchObject({type:'timer.start',payload:{
    title:state.tasks[1].title,task_id:state.tasks[1].id,target_seconds:900,
  }});
});

test('coach links to the supporting exam, skips a suggestion, previews linked steps and cancels without writing',async({page})=>{
  const requests=await open(page,fixture());
  const panel=page.getByRole('region',{name:'Sıradaki çalışma'});
  await expect(panel).toContainText('Türev');
  await expect(page.getByRole('main')).not.toContainText('Özel konu notu');
  await panel.getByRole('button',{name:'Göreve dönüştür'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('AYT · Matematik · Türev');
  await expect(dialog.getByLabel('1. alt adım')).toBeVisible();
  await dialog.getByRole('button',{name:'Vazgeç'}).click();
  await panel.getByRole('button',{name:'Başka öneri'}).click();
  await expect(panel).toContainText('Yanlış analizi');
  await panel.getByRole('button',{name:/Atladıklarımı geri getir/}).click();
  await expect(panel).toContainText('Türev');
  const priorities=page.getByRole('region',{name:'Önceliklerin'});
  const details=priorities.getByRole('button',{name:/Matematik ayrıntıları/});
  const review=priorities.getByRole('button',{name:/Matematik denemesini incele/});
  await expect(details).toHaveAttribute('aria-expanded','false');
  await expect(review).toBeHidden();
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded','true');
  await expect(review).toBeVisible();
  await review.click();
  await expect(page.getByRole('tab',{name:'Yanlış ve boşlar'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByLabel('İncelenen deneme')).toHaveValue('relevant');
  expect(requests).toHaveLength(0);
});

for(const width of [360,1440])test('review questions and evidence respect five remaining minutes at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:820});
  const state=fixture();
  state.manual_study_entries=[{id:'duration',subject:'Tarih',study_date:today,duration_seconds:85*60,created_at:now}];
  state.exams=[];
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state',route=>route.fulfill({json:state}));
  await page.route('**/api/realtime?*',route=>route.fulfill({json:{enabled:false}}));
  await page.goto('/?page=coach');
  await page.getByRole('button',{name:'Türev için planla'}).click();
  await expect(page.getByRole('dialog').getByLabel('Görev günü')).toHaveValue('2026-12-13');
  await page.getByRole('button',{name:'Vazgeç'}).click();
  await page.getByRole('button',{name:'Koça sor',exact:true}).click();
  await page.getByLabel('Koçuna sor').fill('AYT tekrar');
  await page.getByRole('button',{name:'Yanıtla'}).click();
  await expect(page.getByRole('region',{name:'Koça sor'})).toContainText('13 Aralık');
});

test('mobile preferences are opt-in, scoped by account and removable, while the time budget stays in memory',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  const state=fixture();
  const requests=await open(page,state);
  const rhythm=page.getByRole('button',{name:'Hafif',exact:true});
  const focus=page.getByLabel('Önceliğin');
  const owner=state.offlineOwner;
  await page.getByLabel('Ayırabileceğim dakika').fill('12');
  await rhythm.click();
  await page.getByLabel('Plan tercihleri',{exact:true}).click();
  await focus.selectOption('exam');
  await page.getByLabel(/bu cihazda hatırla/).check();
  await page.getByRole('button',{name:'Planı güncelle'}).click();
  await expect(page.getByRole('button',{name:'12 dk başla'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Sıradaki çalışma'})).toContainText('Yanlış analizi');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.reload();
  await expect(rhythm).toHaveAttribute('aria-pressed','true');
  await expect(focus).toHaveValue('exam');
  await expect(page.getByLabel('Ayırabileceğim dakika')).toHaveValue('60');
  state.offlineOwner='33333333-3333-4333-8333-333333333333';
  await page.reload();
  await expect(focus).toHaveValue('balance');
  await expect(rhythm).toHaveAttribute('aria-pressed','false');
  state.offlineOwner=owner;
  await page.reload();
  await page.getByRole('button',{name:'Tercihleri sıfırla'}).click();
  await expect(focus).toHaveValue('balance');
  await page.reload();
  await expect(rhythm).toHaveAttribute('aria-pressed','false');
  expect(requests).toHaveLength(0);
});

test('coach quick questions show one accessible answer and keep the weekly action visible on small screens',async({page})=>{
  const state=fixture();
  state.manual_study_entries=[{id:'m',study_date:today,duration_seconds:42,subject:'Matematik',created_at:now}];
  state.practice_entries=[{id:'p',practice_date:today,subject:null,exam:null,question_count:123,test_count:2,
    revision:1,created_at:now,updated_at:now}];
  const requests=await open(page,state);
  await page.getByRole('button',{name:'Koça sor',exact:true}).click();
  const panel=page.getByRole('region',{name:'Koça sor'});
  const weekly=panel.getByRole('button',{name:'Bu hafta nasıl ilerledim?'});
  const reply=panel.getByRole('status');
  await weekly.press('Enter');
  await expect(weekly).toHaveAttribute('aria-pressed','true');
  await expect(reply.getByRole('heading')).toHaveText('Son 7 gün');
  await expect(reply.locator('dd')).toHaveText(['42 sn','1','123','2']);
  await expect(reply).not.toContainText('Soru ve test kayıtların var');
  await page.getByRole('button',{name:'Büyük yazı'}).click();
  await page.setViewportSize({width:320,height:760});
  await panel.getByRole('button',{name:'20 dakikam var'}).click();
  await expect(weekly).toHaveAttribute('aria-pressed','false');
  await expect(reply.locator('dl')).toHaveCount(0);
  await expect(reply.getByRole('button',{name:'20 dakikalık planı uygula'})).toBeInViewport();
  await weekly.click();
  const link=reply.getByRole('button',{name:'Haftamı incele'});
  await expect(link).toBeInViewport();
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await link.click();
  await expect(page.getByRole('button',{name:'Haftalık özet',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(requests).toHaveLength(0);
});

test('local questions adapt the schedule and only the selected focus is submitted on explicit AI request',async({page})=>{
  const requests=await open(page,fixture());
  const ask=page.getByRole('button',{name:'Koça sor',exact:true});
  await ask.click();
  await page.getByLabel('Koçuna sor').fill('Yorgunum 35 dakikam var');
  await page.getByRole('button',{name:'Yanıtla'}).click();
  await page.getByRole('button',{name:'35 dakikalık planı uygula'}).click();
  await expect(page.getByLabel('Ayırabileceğim dakika')).toHaveValue('35');
  await expect(page.getByRole('button',{name:'Hafif',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'7 günlük plan',exact:true}).click();
  const balance=page.getByRole('region',{name:'7 günlük görev dengesi'});
  await expect(balance).toContainText('Planında kalan 35 dk');
  await expect(balance).not.toContainText('Hedefe kalan 35 dk');
  await ask.click();
  await page.getByLabel('Koçuna sor').fill('Deneme sonucu özel cümlem');
  await page.getByRole('button',{name:'Yanıtla'}).click();
  await expect(page.getByRole('main')).toContainText('7 yanlış');
  await page.getByRole('button',{name:'Rapor ayarlarını aç'}).click();
  const controls=page.getByTestId('analysis-controls');
  await expect(controls.getByLabel('Rapor dönemi')).toHaveValue('7');
  await expect(controls.getByLabel('Rapor sorusu')).toHaveValue('results');
  expect(requests).toHaveLength(0);
  await controls.getByRole('button',{name:'Rapor oluştur'}).click();
  await expect.poll(()=>requests.length).toBe(1);
  expect(requests[0]).toEqual({action:'report',request_id:expect.any(String),focus:'results',start_date:'2026-12-06',end_date:today});
});

test('coach orbit respects motion and display preferences without blocking the start button',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
  const state=fixture();
  state.settings!.reduced_motion=false;
  const requests=await open(page,state);
  const session=page.getByRole('region',{name:'Sıradaki çalışma'});
  const orbit=session.locator('[data-coach-orbit]');
  const start=session.getByRole('button',{name:/dk başla/});
  const moving=()=>orbit.evaluate(node=>node.getAnimations({subtree:true})
    .some(animation=>animation instanceof CSSAnimation&&animation.playState==='running'));
  await expect(orbit).toBeVisible();
  await expect(orbit).toHaveAttribute('aria-hidden','true');
  await expect(orbit).toHaveCSS('pointer-events','none');
  await expect.poll(moving).toBe(true);
  await start.click({trial:true});
  await session.getByRole('button',{name:'Animasyonu duraklat'}).click();
  await expect.poll(moving).toBe(false);
  await page.reload();
  const play=session.getByRole('button',{name:'Animasyonu oynat'});
  await expect(play).toBeVisible();
  await expect.poll(moving).toBe(false);
  await play.click();
  await expect.poll(moving).toBe(true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(session.getByRole('button',{name:'Animasyonu duraklat'})).toBeHidden();
  await expect.poll(moving).toBe(false);
  await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'active'});
  await expect(orbit).toBeHidden();
  await start.click({trial:true});
  await page.emulateMedia({forcedColors:'none'});
  await page.evaluate(()=>localStorage.setItem('yksim-simple','true'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-simple','true');
  await start.click({trial:true});
  await expect(orbit).toBeHidden();
  expect(requests).toHaveLength(0);
});

test('coach orbit changes palette across all themes without restarting or resuming motion',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
  const state=fixture();
  state.settings!.reduced_motion=false;
  const requests=await open(page,state);
  const session=page.getByRole('region',{name:'Sıradaki çalışma'});
  const orbit=session.locator('[data-coach-orbit]');
  await expect(orbit).toBeVisible();
  const samples=await orbit.evaluate(async(node,modes)=>{
    const animations=node.getAnimations({subtree:true}).filter(a=>a instanceof CSSAnimation);
    await Promise.all(animations.map(a=>a.ready));
    const starts=animations.map(a=>a.startTime);
    const results=[];
    for(const mode of modes){
      Object.assign(document.documentElement.dataset,mode);
      await new Promise<number>(requestAnimationFrame);
      const current=node.getAnimations({subtree:true});
      results.push({...mode,
        uninterrupted:animations.length>0&&animations.every((a,i)=>current.includes(a)&&a.startTime===starts[i]&&a.playState==='running'),
        rings:Array.from(node.querySelectorAll('linearGradient stop'),el=>getComputedStyle(el).stopColor).join(),
        moons:Array.from(node.querySelectorAll('[data-orbit-moon]'),el=>getComputedStyle(el).color).join(),
        planet:getComputedStyle(node.querySelector('[data-orbit-planet]')!).backgroundImage,
      });
    }
    return results;
  },coachThemes);
  for(const sample of samples)expect(sample.uninterrupted,sample.theme+' '+sample.appearance).toBe(true);
  for(const mode of ['light','dark']){
    const six=samples.filter(s=>s.appearance===mode||s.theme==='white'||s.theme==='black');
    for(const part of ['rings','moons','planet'] as const)expect(new Set(six.map(s=>s[part])).size,mode+' '+part).toBe(6);
  }
  const paused=()=>orbit.evaluate(node=>{
    const animations=node.getAnimations({subtree:true}).filter(a=>a instanceof CSSAnimation);
    return animations.length>0&&animations.every(a=>a.playState==='paused');
  });
  await session.getByRole('button',{name:'Animasyonu duraklat'}).click();
  await expect.poll(paused).toBe(true);
  await page.evaluate(()=>{Object.assign(document.documentElement.dataset,{theme:'rose',appearance:'light'});});
  await expect(session.getByRole('button',{name:'Animasyonu oynat'})).toBeVisible();
  await expect.poll(paused).toBe(true);
  expect(requests).toHaveLength(0);
});
