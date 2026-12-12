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
  const step=session.getByRole('listitem').first();
  const fontSize=()=>step.evaluate(node=>parseFloat(getComputedStyle(node).fontSize));
  const standard=await fontSize();
  expect(standard).toBeGreaterThanOrEqual(17);
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  expect(await fontSize()).toBeGreaterThan(standard+2);
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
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
  await page.getByRole('button',{name:/Matematik denemesini incele/}).click();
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
