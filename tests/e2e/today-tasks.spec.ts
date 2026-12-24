import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState, type Task} from '../../src/lib/domain/types';
import {defaultSetup, emptyEducation} from '../../src/lib/education';

const day = '2026-12-12', now = day + 'T09:00:00.000Z';
const suggested: Task = {
  id:'11111111-1111-4111-8111-111111111111', title:'Paragraf çalışması', plan_date:day, exam:'TYT', subject:'Türkçe',
  topic_id:null, resource:'', completion_criteria:'', planned_minutes:30, difficulty:'medium', progress:0,
  weight_override:null, priority:'high', position:0, notes:'Önce süre tutmadan çöz.', study_type:'Soru çözümü',
  steps:[{id:'44444444-4444-4444-8444-444444444444',title:'İlk testi çöz',completed:false},
    {id:'55555555-5555-4555-8555-555555555555',title:'Yanlışları incele',completed:false}],
  revision:4, created_at:now, updated_at:now,
};
const other: Task = {...suggested, id:'22222222-2222-4222-8222-222222222222', title:'Geometri tekrarı',
  subject:'Matematik', study_type:'Tekrar', position:1, priority:'normal', planned_minutes:20, steps:[], notes:'Üçgenlere dön.'};

async function openTasks(page: Page, tasks: Task[], timer = true) {
  const profile = defaultSetup().profile;
  profile.modules.timer = timer;
  const state: AppState = {...emptyState(true), authenticated:true, server_now:now, tasks,
    education:{...emptyEducation(),profile:{...profile,active_term_id:null,onboarding_completed_at:now,revision:1}}};
  const sent: unknown[] = [];
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state', route=>route.fulfill({json:state}));
  await page.route('**/api/analysis', route=>route.fulfill({json:{reports:[]}}));
  await page.route('**/api/classroom/session', route=>route.fulfill({json:{account:null}}));
  await page.route('**/api/calendar/today', route=>route.fulfill({json:{
    connected:false,date:day,timezone:'Europe/Istanbul',events:[],refreshedAt:null,
  }}));
  await page.route('**/api/command', route=>{
    const command = route.request().postDataJSON();
    sent.push(command);
    const {type, payload, request_id} = command;
    const id = type === 'timer.start' ? '33333333-3333-4333-8333-333333333333' : payload.id;
    if (type === 'timer.start') {
      state.sessions = [{...payload,id,started_at:now,active_since:now,status:'running',accumulated_seconds:0,finished_at:null,revision:1}];
      state.intervals = [{id:'interval',session_id:id,started_at:now,ended_at:null}];
    } else if (type === 'task.update' && id === suggested.id && payload.steps?.length) {
      const steps: Task['steps'] = payload.steps;
      const progress = steps.filter(step=>step.completed).length / steps.length;
      state.tasks = state.tasks.map(task=>task.id === id ? {...task,steps,progress,revision:task.revision+1} : task);
    } else return route.abort();
    return route.fulfill({json:{ok:true,request_id,id,replayed:false,state}});
  });
  await page.goto('/');
  const card = page.locator('.tasks-summary-card');
  const rows = card.locator('.task-line');
  await expect(rows).toHaveCount(tasks.length);
  return {card,rows,sent};
}

test('Today filters show high, normal and low priorities in stable plan order without writing', async ({page})=>{
  const tasks: Task[] = [
    {...other,id:'low',position:0,priority:'low',title:'Düşük'},
    {...other,id:'normal',position:1,title:'Normal'},
    {...other,id:'done-normal',position:2,title:'Biten normal',progress:1},
    {...other,id:'high-b',position:4,priority:'high',title:'İkinci öncelikli'},
    {...other,id:'high-a',position:3,priority:'high',title:'İlk öncelikli'},
    {...other,id:'done-high',position:5,priority:'high',title:'Biten öncelikli',progress:1},
  ];
  const {card,rows,sent} = await openTasks(page,tasks);
  const titles = rows.locator('strong');
  await expect(titles).toHaveText(['İlk öncelikli','İkinci öncelikli','Biten öncelikli','Normal','Biten normal','Düşük']);
  await card.getByRole('button',{name:/Bekleyen/}).click();
  await expect(titles).toHaveText(['İlk öncelikli','İkinci öncelikli','Normal','Düşük']);
  await card.getByRole('button',{name:/Tamamlanan/}).click();
  await expect(titles).toHaveText(['Biten öncelikli','Biten normal']);
  expect(sent).toEqual([]);
});

test('a timed priority item leads both the list and the suggestion while reviews stay separate',async ({page})=>{
  const {card,rows}=await openTasks(page,[
    {...other,id:'review',study_type:'Aralıklı tekrar',priority:'low',title:'Periyodik sistem',position:0},
    {...other,id:'practice',title:'10:45 | Soru çözümü | Esas ölçü',study_type:'Soru çözümü',position:1},
    {...other,id:'analysis',title:'13:15 | Yanlış analizi | AYT matematik',study_type:'Yanlış analizi',priority:'high',position:2}
  ]);
  await expect(rows.locator('strong')).toHaveText(['13:15 · AYT matematik','10:45 · Esas ölçü','Periyodik sistem']);
  await expect(card.locator('summary').first()).toContainText('AYT matematik');
  await expect(rows.last()).not.toBeVisible();
  await expect(card.getByRole('button',{name:/Tümü/})).toContainText('2');
});

test('Başla uses the expanded task and its remaining time instead of the suggested task', async ({page})=>{
  const {card,rows,sent} = await openTasks(page,[suggested,other]);
  await expect(card.locator('details summary')).toContainText(suggested.title);
  const row = rows.filter({hasText:other.title});
  const toggle = row.locator('button[aria-expanded]');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(row.getByText(other.notes)).toBeVisible();
  await toggle.press('Space');
  await expect(row.getByText(other.notes)).toBeHidden();
  await toggle.click();
  expect(sent).toHaveLength(0);
  await row.getByRole('button',{name:'Başla',exact:true}).click();
  const timer = page.getByRole('dialog',{name:'Çalışma sayacı'});
  await expect(timer.getByRole('heading',{name:other.title})).toBeVisible();
  await expect(timer.locator('.timer-digits')).toHaveText('00:20:00');
  await expect.poll(()=>sent.length).toBe(1);
  expect(sent[0]).toMatchObject({type:'timer.start',payload:{task_id:other.id,title:other.title,subject:other.subject,
    study_type:other.study_type,mode:'countdown',target_seconds:1200}});
});

test('long mobile task details allow individual steps with the timer disabled', async ({page})=>{
  await page.setViewportSize({width:320,height:800});
  const task = {...suggested,title:suggested.title+' '+'A'.repeat(180)};
  const {rows,sent} = await openTasks(page,[task],false);
  await rows.locator('button[aria-expanded]').click();
  await expect(rows.getByText(task.notes)).toBeVisible();
  await expect(rows.getByRole('button',{name:'Başla',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(sent).toHaveLength(0);
  const [first,second] = task.steps;
  const check = rows.getByRole('checkbox',{name:first.title,exact:true});
  await check.check();
  await expect(check).toBeChecked();
  await expect(rows.getByRole('checkbox',{name:second.title,exact:true})).not.toBeChecked();
  await expect.poll(()=>sent.length).toBe(1);
  expect(sent[0]).toMatchObject({type:'task.update',payload:{id:task.id,expected_revision:task.revision,
    steps:[{...first,completed:true},second]}});
});

test('undo restores the prior steps after completing a task in the pending filter', async ({page})=>{
  const [first, second] = suggested.steps;
  const task = {...suggested, progress:0.5, steps:[{...first,completed:true},second]};
  const {card,rows,sent} = await openTasks(page,[task,other]);
  await card.getByRole('button',{name:/^Bekleyen/}).click();
  await rows.first().getByRole('button',{name:task.title+' görevini tamamla'}).click();
  await expect(rows).toHaveCount(1);
  await card.getByRole('button',{name:'Geri al',exact:true}).click();
  await expect(rows).toHaveCount(2);
  const trigger = rows.first().locator('button[aria-expanded]');
  await trigger.click();
  const checks = rows.first().getByRole('checkbox');
  await expect(checks.first()).toBeChecked();
  await expect(checks.last()).not.toBeChecked();
  await checks.last().press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await expect.poll(()=>sent.length).toBe(2);
  expect(sent[1]).toMatchObject({type:'task.update',payload:{id:task.id,expected_revision:task.revision+1,
    progress:0.5,steps:task.steps}});
});
