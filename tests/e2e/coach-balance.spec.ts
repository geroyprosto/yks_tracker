import {expect,test,type Page} from '@playwright/test';
import {emptyState,type AppState,type Task} from '../../src/lib/domain/types';

const today = '2026-12-12';
const tomorrow = '2026-12-13';
const stamp = today + 'T09:00:00Z';
const taskId = '11111111-1111-4111-8111-111111111111';
const title = 'Fonksiyon alıştırmaları';

async function openBalance(page:Page,mobile:boolean,originalTitle=title) {
  await page.setViewportSize(mobile ? {width:360,height:800} : {width:1366,height:900});
  await page.clock.setFixedTime(new Date(stamp));
  const task:Task = {
    id:taskId,title:originalTitle,plan_date:today,exam:'TYT',subject:'Matematik',topic_id:null,resource:'',completion_criteria:'',
    planned_minutes:60,difficulty:'medium',progress:0.5,weight_override:null,priority:'low',position:1,notes:'Görev notu',
    study_type:'Soru çözümü',revision:4,created_at:stamp,updated_at:stamp,
    steps:[{id:'a',title:'İlk test',completed:true},{id:'b',title:'İkinci test',completed:false}],
  };
  const state:AppState = {...emptyState(true), authenticated:true, server_now:stamp,
    settings:{display_name:'Öğrenci',exam_year:2027,exam_date:null,target_rank:null,timezone:'Europe/Istanbul',
      weekday_targets:[0,0,0,0,0,60,90],daily_target_minutes:60,task_share:0.7,
      difficulty_factors:{easy:1,medium:1.25,hard:1.5},theme:'ocean',appearance:'dark',reduced_motion:true,simple_view:false,revision:1},
    manual_study_entries:[{id:'manual',study_date:today,subject:'Fizik',duration_seconds:1800,created_at:stamp}],
    tasks:[task,
      {...task,id:'22222222-2222-4222-8222-222222222222',title:'Öncelikli çalışma',priority:'high',position:0},
      {...task,id:'33333333-3333-4333-8333-333333333333',title:'Planlı tekrar',study_type:'Aralıklı tekrar',plan_date:tomorrow,position:6}],
  };
  const writes:unknown[] = [];
  await page.route('**/api/state',route=>route.fulfill({json:state}));
  await page.route('**/api/classroom/session',route=>route.fulfill({json:{account:null}}));
  await page.route('**/api/analysis',route=>route.fulfill({json:{reports:[]}}));
  await page.route('**/api/calendar/today',route=>route.fulfill({json:{
    connected:false,date:today,timezone:'Europe/Istanbul',events:[],refreshedAt:stamp,
  }}));
  await page.route('**/api/command',route=>{
    const input = route.request().postDataJSON();
    writes.push(input);
    const {id,expected_revision,plan_date,position} = input.payload;
    if (input.type !== 'task.update' || id !== taskId || expected_revision !== task.revision) {
      return route.fulfill({status:409,json:{ok:false,error:{code:'CONFLICT',message:'Görev değişti.'}}});
    }
    state.tasks[0] = {...task,plan_date,position,revision:task.revision+1};
    return route.fulfill({json:{ok:true,id,request_id:input.request_id,replayed:false,state}});
  });
  await page.goto('/');
  if (mobile) await page.getByRole('button',{name:'Menüyü aç',exact:true}).click();
  await page.getByRole('navigation',{name:'Ana gezinme'}).getByRole('button',{name:'Koçum',exact:true}).click();
  await page.getByRole('button',{name:'7 günlük plan',exact:true}).click();
  const panel = page.getByRole('region',{name:'7 günlük görev dengesi'});
  await expect(panel.getByRole('group',{name:'Günlük görev yükü'}).getByRole('button')).toHaveCount(7);
  const day = panel.locator('summary').filter({hasText:'2 açık görev'});
  await expect(day).toBeVisible();
  await expect(day).toContainText('Hedefe kalan 30 dk');
  await expect(day).toContainText('30 dk fazla');
  const inspect = panel.getByRole('button',{name:'Taşımayı incele'});
  await inspect.click();
  const dialog = page.getByRole('dialog',{name:'Görevi başka güne taşı'});
  await expect(dialog.getByText(originalTitle,{exact:true})).toBeVisible();
  await expect(dialog.getByText(/planı süre hedefini 30 dk aşıyor/)).toBeVisible();
  await expect(dialog.getByText('1 sa → 30 dk',{exact:true})).toBeVisible();
  await expect(dialog.getByText('30 dk → 1 sa',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Vazgeç'}).click();
  await expect(dialog).not.toBeVisible();
  expect(writes).toEqual([]);
  return {panel,dialog,inspect,writes,state};
}

test('the day and move rows show a matching duration once and keep the original title for review',async ({page})=>{
  const original = title + ' • 30 dk';
  const {panel,writes,state} = await openBalance(page,true,original);
  const move = panel.getByRole('article');
  await expect(move.getByRole('button',{name:title,exact:true})).toBeVisible();
  await expect(move.getByText('30 dk',{exact:true})).toBeVisible();
  await expect(move).not.toContainText('planı süre hedefini');
  const day = panel.locator('summary').filter({hasText:'2 açık görev'});
  await day.press('Enter');
  const task = panel.locator('details').getByRole('button',{name:/Fonksiyon alıştırmaları/});
  await expect(task).toBeVisible();
  await expect(task).toHaveAccessibleName(title + ' 30 dk');
  const help = panel.getByText('Süreler nasıl hesaplanıyor?');
  const note = panel.getByText(/Süreler açık adımlara/);
  await expect(note).toBeHidden();
  await help.press('Space');
  await expect(note).toBeVisible();
  expect(state.tasks[0].title).toBe(original);
  expect(writes).toEqual([]);
});

test('coach previews the changed days and sends one revision-checked move only after approval',async ({page})=>{
  const {panel,dialog,inspect,writes,state} = await openBalance(page,false);
  await inspect.click();
  await dialog.getByRole('button',{name:'Taşımayı onayla'}).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(()=>writes.length).toBe(1);
  await expect(page.locator('.sync-status')).toContainText('Hesabın güncel');
  expect(writes).toEqual([{type:'task.update',request_id:expect.any(String),
    payload:{id:taskId,expected_revision:4,plan_date:tomorrow,position:7}}]);
  await expect(panel.getByText('Şu an taşıma önerisi yok.')).toBeVisible();
  expect(state.tasks[0]).toMatchObject({plan_date:tomorrow,progress:0.5,steps:[{completed:true},{completed:false}]});
});

test('mobile coach can cancel and open the exact original task without writing',async ({page})=>{
  const {panel,writes} = await openBalance(page,true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await panel.getByRole('article').getByRole('button',{name:title,exact:true}).click();
  const row = page.locator('[data-task-id="' + taskId + '"]');
  await expect(row).toBeFocused();
  await expect(row.getByRole('checkbox',{name:'İlk test'})).toBeChecked();
  await expect(row.getByRole('checkbox',{name:'İkinci test'})).not.toBeChecked();
  expect(writes).toEqual([]);
});
