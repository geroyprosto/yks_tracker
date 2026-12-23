import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState, type Task} from '../../src/lib/domain/types';
import {defaultSetup, emptyEducation} from '../../src/lib/education';

const day = '2026-12-12';
const now = day + 'T09:00:00.000Z';
const courseId = '11111111-1111-4111-8111-111111111111';
const topicId = '22222222-2222-4222-8222-222222222222';
const shortId = '33333333-3333-4333-8333-333333333333';
const sessionId = '44444444-4444-4444-8444-444444444444';

function student(): AppState {
  const state: AppState = {...emptyState(true), authenticated:true, server_now:now};
  const shorter: Task = {
    id:shortId, course_id:courseId, title:'Fonksiyon tekrarı', plan_date:day, exam:'TYT', subject:'Matematik',
    topic_id:topicId, resource:'', completion_criteria:'', planned_minutes:15, difficulty:'medium', progress:0,
    weight_override:null, priority:'normal', position:1, notes:'Sadece görev notu', study_type:'Tekrar',
    steps:[], revision:1, created_at:now, updated_at:now,
  };
  state.tasks = [{...shorter, id:'55555555-5555-4555-8555-555555555555', title:'Problemler', position:0, planned_minutes:40}, shorter];
  state.education = {
    ...emptyEducation(),
    profile:{...defaultSetup().profile, active_term_id:null, onboarding_completed_at:now, revision:1},
    courses:[{id:courseId, term_id:null, name:'Matematik', normalized_name:'matematik', context:'yks', exam:'TYT',
      archived:false, revision:1, created_at:now, updated_at:now}],
  };
  state.day_plans = [{id:'plan', plan_date:day, version:1, target_minutes:50, task_share:0.7,
    difficulty_factors:{easy:1, medium:1.25, hard:1.5}, snapshot:[], changed_at:now}];
  state.manual_study_entries = [{id:'manual', study_date:day, subject:'Fizik', duration_seconds:27 * 60, created_at:now}];
  return state;
}

async function open(page: Page, state: AppState) {
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state', route => route.fulfill({json:state}));
  await page.route('**/api/analysis', route => route.fulfill({json:{reports:[]}}));
  await page.route('**/api/classroom/session', route => route.fulfill({json:{account:null}}));
  await page.route('**/api/calendar/today', route => route.fulfill({json:{
    connected:false, date:day, timezone:'Europe/Istanbul', events:[], refreshedAt:now,
  }}));
  await page.goto('/');
  const panel = page.locator('.tasks-summary-card details');
  await expect(panel.locator('summary')).toContainText('Sıradaki öneri');
  return panel;
}

test('a timed plan offers the full lesson before its shorter practice until a budget is selected',async ({page}) => {
  const state=student();
  state.tasks[0]={...state.tasks[0],title:'08:45 | Konu anlatımı | Yönlü açılar',study_type:'Konu anlatımı',planned_minutes:90};
  state.tasks[1]={...state.tasks[1],title:'10:45 | Soru çözümü | Esas ölçü',study_type:'Soru çözümü',planned_minutes:45};
  const panel=await open(page,state);
  await expect(panel.locator('summary')).toContainText('Yönlü açılar');
  await expect(panel.locator('summary')).toContainText('90 dk');
  await panel.locator('summary').click();
  await expect(panel.getByRole('button',{name:/90 dakikalık sayacı başlat/})).toBeVisible();
  await panel.getByRole('button',{name:'45 dk',exact:true}).click();
  await expect(panel.locator('summary')).toContainText('Esas ölçü');
});

test('Today adapts to available time and starts only the chosen task without changing the plan', async ({page}) => {
  const state = student();
  const sent: unknown[] = [];
  let release!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;});
  await page.route('**/api/command', async route => {
    const command = route.request().postDataJSON();
    sent.push(command);
    await held;
    state.sessions = [{...command.payload, id:sessionId, started_at:now, active_since:now, status:'running',
      accumulated_seconds:0, finished_at:null, revision:1}];
    state.intervals = [{id:'interval', session_id:sessionId, started_at:now, ended_at:null}];
    await route.fulfill({json:{ok:true, request_id:command.request_id, id:sessionId, replayed:false, state}});
  });
  const panel = await open(page,state);
  try {
    const summary = panel.locator('summary');
    await expect(summary).toContainText('Fonksiyon tekrarı');
    await summary.click();
    await expect(panel).toContainText('Hedefe 23 dk kaldı');
    await expect(panel.getByRole('button', {name:'23 dk', exact:true})).toHaveAttribute('aria-pressed','true');
    await panel.getByRole('button', {name:'45 dk', exact:true}).click();
    await expect(summary).toContainText('Problemler');
    await expect(summary).toContainText('40 dk');
    await panel.getByRole('button', {name:/Başka görev/}).click();
    await expect(summary).toContainText('Fonksiyon tekrarı');
    expect(sent).toEqual([]);
    await panel.getByRole('button', {name:/15 dakikalık sayacı başlat/}).click();
    const timer = page.getByRole('dialog', {name:'Çalışma sayacı'});
    await expect(timer.getByRole('heading', {name:'Fonksiyon tekrarı'})).toBeVisible();
    await expect(timer.locator('.timer-digits')).toHaveText('00:15:00');
    await expect(panel).toHaveCount(0);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({request_id:expect.any(String), type:'timer.start', payload:{
      title:'Fonksiyon tekrarı', task_id:shortId, course_id:courseId, topic_id:topicId, subject:'Matematik',
      study_type:'Tekrar', mode:'countdown', target_seconds:900,
    }});
  } finally {release();}
  await expect(page.locator('.sync-status')).toContainText('Hesabın güncel');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', {name:'Fonksiyon tekrarı görevini tamamla'})).toBeVisible();
  await expect(page.locator('.task-line strong')).toHaveText(['Problemler','Fonksiyon tekrarı']);
  expect(sent).toHaveLength(1);
});

test('mobile suggestion shows the carried task deadline and first open step without writing', async ({page}) => {
  const state = student();
  state.tasks[0] = {...state.tasks[0], title:'Problemler ' + 'A'.repeat(150), priority:'high', plan_date:'2026-12-10',
    planned_minutes:90, progress:0.5, steps:[
      {id:'a', title:'Giriş', completed:true}, {id:'b', title:'Yanlışlara dön', completed:false},
    ]};
  let writes = 0;
  await page.route('**/api/command', route => {writes++; return route.abort();});
  await page.setViewportSize({width:360,height:800});
  const panel = await open(page,state);
  await panel.locator('summary').press('Enter');
  await expect(panel.getByText(/13 Aralık tarihinde silinir/)).toBeVisible();
  await expect(panel.getByText('Yanlışlara dön', {exact:true})).toBeVisible();
  await expect(panel.getByText(/Tahmini kalan süre 45 dk/)).toBeVisible();
  await panel.getByRole('button', {name:'15 dk', exact:true}).click();
  await expect(panel.locator('summary')).toContainText('15 dk');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(writes).toBe(0);
});
