import {expect, test} from '@playwright/test';
import {emptyState, type AppState, type Topic} from '../../src/lib/domain/types';

const topic: Topic = {
  id: '00000000-0000-4000-8000-000000000001', exam: 'TYT', subject: 'Fizik', name: 'Işığın Kırılması',
  parent_id: null, mastery: 4, notes: '', review_requested: false, source: '', next_step: 'Deney sorusunu çöz',
  revision: 2, updated_at: '2026-12-01T12:00:00Z',
};

test('topic review list supports Turkish lookup, keyboard toggling, combined filters and clearing', async ({page}) => {
  const state: AppState = {...emptyState(true), authenticated: true, server_now: topic.updated_at,
    topics: [topic, {...topic, id: '00000000-0000-4000-8000-000000000002', name: 'Ses', mastery: 1}]};
  const writes: Record<string, unknown>[] = [];
  await page.route('**/api/state', route => route.fulfill({json: state}));
  await page.route('**/api/calendar/today', route => route.fulfill({json: {
    connected: false, date: '2026-12-01', timezone: 'Europe/Istanbul', events: [], refreshedAt: null,
  }}));
  await page.route('**/api/command', route => {
    const {request_id, type, payload} = route.request().postDataJSON();
    writes.push({type, payload});
    state.topics[0] = {...state.topics[0], review_requested: payload.review_requested, revision: state.topics[0].revision + 1};
    return route.fulfill({json: {id: topic.id, request_id, replayed: false, state}});
  });
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Konularım'}).click();
  const search = page.getByRole('textbox', {name: 'Konu ara'});
  const review = page.getByRole('button', {name: /Tekrar listem/});
  const progress = page.getByRole('progressbar', {name: 'Tamamlanan konular'});
  await search.fill('  kirilmasi  tyt   FIZIK ');
  await expect(page.getByRole('button', {name: 'Ses', exact: true})).toBeHidden();
  await page.getByRole('button', {name: 'Işığın Kırılması tekrar listesine ekle'}).press('Enter');
  await expect.poll(() => writes.length).toBe(1);
  await expect(review).toHaveText(/Tekrar listem\s*1/);
  await expect(progress).toHaveAttribute('aria-valuenow', '50');
  await search.clear();
  await review.click();
  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Deney sorusunu çöz')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Ses', exact: true})).toBeHidden();
  await page.getByRole('combobox', {name: 'Öğrenme düzeyi filtresi'}).selectOption('1');
  await expect(page.getByRole('heading', {name: 'Eşleşen konu yok'})).toBeVisible();
  await page.getByRole('combobox', {name: 'Öğrenme düzeyi filtresi'}).selectOption('4');
  const remove = page.getByRole('button', {name: 'Işığın Kırılması tekrar listesinden çıkar'});
  await expect(remove).toBeVisible();
  for (const width of [1024, 768, 360, 320]) {
    await page.setViewportSize({width, height: 780});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await remove.click();
  await expect(page.getByRole('heading', {name: 'Tekrar listen boş'})).toBeVisible();
  await page.getByRole('button', {name: 'Filtreleri temizle'}).click();
  await expect(search).toBeFocused();
  await expect(review).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', {name: 'Ses', exact: true})).toBeVisible();
  await expect(progress).toHaveAttribute('aria-valuenow', '50');
  await expect.poll(() => writes).toEqual([
    {type: 'topic.update', payload: {id: topic.id, expected_revision: 2, review_requested: true}},
    {type: 'topic.update', payload: {id: topic.id, expected_revision: 3, review_requested: false}},
  ]);
});

test('planning a review keeps the topic, does not copy private notes, and requires an explicit save', async ({page}) => {
  const item = {...topic, review_requested:true, notes:'Özel not'};
  const state: AppState = {...emptyState(true), authenticated:true, server_now:topic.updated_at, topics:[item]};
  await page.clock.setFixedTime(new Date(topic.updated_at));
  const writes: unknown[] = [];
  await page.route('**/api/state', route => route.fulfill({json:state}));
  await page.route('**/api/command', route => {
    const {request_id,type,payload} = route.request().postDataJSON();
    writes.push({type,payload});
    state.tasks.push({...payload, id:request_id, progress:0, revision:1, position:0, created_at:topic.updated_at,
      updated_at:topic.updated_at, weight_override:null, resource:'', completion_criteria:''});
    return route.fulfill({json:{ok:true,id:request_id,request_id,replayed:false,state}});
  });
  await page.goto('/');
  await page.getByRole('navigation',{name:'Ana gezinme'}).getByRole('button',{name:'Konularım'}).click();
  const plan = page.getByRole('button',{name:topic.name + ' için tekrar planla'});
  await plan.click();
  const dialog = page.getByRole('dialog',{name:'Tekrar planla'});
  await dialog.getByRole('button',{name:'Vazgeç'}).click();
  expect(writes).toEqual([]);
  await plan.click();
  await dialog.getByRole('button',{name:'Yarın'}).click();
  await dialog.getByLabel('Planlanan net dakika').fill('25');
  await dialog.getByRole('button',{name:'Görevi kaydet'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Açık görev · 2 Ara 2026')).toBeVisible();
  expect(writes).toMatchObject([{type:'task.create',payload:{topic_id:topic.id,exam:'TYT',subject:'Fizik',
    study_type:'Tekrar',plan_date:'2026-12-02',planned_minutes:25,notes:''}}]);
  expect(item.mastery).toBe(4);
});

test('changing a topic exam requires an explicit valid parent before saving', async ({page}) => {
  const child = {...topic, id: '00000000-0000-4000-8000-000000000002', name: 'Mercekler', parent_id: topic.id};
  const alternate = {...topic, id: '00000000-0000-4000-8000-000000000003', exam: 'AYT' as const, name: 'Optik'};
  const state: AppState = {...emptyState(true), authenticated: true, server_now: topic.updated_at, topics: [topic, child, alternate]};
  await page.route('**/api/state', route => route.fulfill({json: state}));
  await page.route('**/api/calendar/today', route => route.fulfill({json: {
    connected: false, date: '2026-12-01', timezone: 'Europe/Istanbul', events: [], refreshedAt: null,
  }}));
  const writes: Record<string, unknown>[] = [];
  await page.route('**/api/command', route => {
    const {request_id, type, payload} = route.request().postDataJSON();
    writes.push({type, payload});
    state.topics[1] = {...child, ...payload, revision: child.revision + 1};
    return route.fulfill({json: {id: child.id, request_id, replayed: false, state}});
  });
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Konularım'}).click();
  await page.getByRole('button', {name: 'Mercekler', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Mercekler'});
  const parent = dialog.getByRole('combobox', {name: /Üst konu/});
  await expect(parent).toHaveValue(topic.id);
  await expect(parent.locator('option')).toHaveCount(2);
  await dialog.getByRole('combobox', {name:'Sınav', exact:true}).selectOption('AYT');
  await expect(parent).toHaveValue('');
  await dialog.getByRole('button', {name: 'Kaydet'}).click();
  await expect(parent).toBeFocused();
  expect(writes).toHaveLength(0);
  await parent.selectOption(alternate.id);
  await dialog.getByRole('button', {name: 'Kaydet'}).click();
  await expect(dialog).toBeHidden();
  expect(writes).toMatchObject([{type: 'topic.update', payload: {
    id: child.id, expected_revision: child.revision, exam: 'AYT', subject: 'Fizik', parent_id: alternate.id,
  }}]);
});

test('the review calendar preselects a free 20-minute slot, then moves a confirmed suggestion to planned', async ({page}) => {
  const item = {...topic,review_requested:true};
  const plan = {id:'plan',plan_date:'2026-12-01',target_minutes:10,version:1,task_share:0.7,
    difficulty_factors:{easy:1,medium:1.25,hard:1.5},snapshot:[],changed_at:topic.updated_at};
  const state:AppState = {...emptyState(true),authenticated:true,server_now:topic.updated_at,topics:[item],
    topic_history:[{id:'event',topic_id:topic.id,old_mastery:1,new_mastery:2,changed_at:'2026-11-25T09:00:00Z'}],
    day_plans:[plan,{...plan,id:'next',plan_date:'2026-12-02',target_minutes:60}]};
  const writes: unknown[] = [];
  await page.clock.setFixedTime(new Date(topic.updated_at));
  await page.route('**/api/state', route=>route.fulfill({json:state}));
  await page.route('**/api/command', route=>{
    const {request_id,type,payload}=route.request().postDataJSON();
    writes.push({type,payload});
    state.tasks.push({...payload,id:request_id,progress:0,revision:1,position:0,created_at:topic.updated_at,
      updated_at:topic.updated_at,weight_override:null,resource:'',completion_criteria:''});
    return route.fulfill({json:{ok:true,id:request_id,request_id,replayed:false,state}});
  });
  await page.goto('/');
  await page.getByRole('navigation',{name:'Ana gezinme'}).getByRole('button',{name:'Konularım'}).click();
  const calendar=page.getByRole('region',{name:'Tekrar takvimi'});
  await expect(calendar).toContainText('İlk tekrar · 29 Kas');
  await expect(calendar).toContainText('2 Ara · 20 dk');
  await expect(calendar).toContainText('Önerilerle 20 / 60 dk');
  await calendar.getByRole('button',{name:topic.name+' için öneriyi aç'}).click();
  const dialog=page.getByRole('dialog',{name:'Tekrar planla'});
  await expect(dialog.getByLabel('Görev günü')).toHaveValue('2026-12-02');
  await expect(dialog.getByLabel('Planlanan net dakika')).toHaveValue('20');
  expect(writes).toHaveLength(0);
  await dialog.getByRole('button',{name:'Görevi kaydet'}).click();
  await expect(dialog).toBeHidden();
  await expect(calendar.getByRole('button',{name:/^Planlı/})).toHaveAttribute('aria-pressed','true');
  await expect(calendar).toContainText('2 Ara · 20 dk');
  await expect(page.getByRole('button',{name:topic.name+' için tekrar planla'})).toHaveCount(0);
  expect(writes).toMatchObject([{type:'task.create',payload:{topic_id:topic.id,plan_date:'2026-12-02',planned_minutes:20}}]);
});

test('an existing spaced review is visible once in the calendar without creating a second task', async ({page}) => {
  const state:AppState = {...emptyState(true),authenticated:true,server_now:topic.updated_at,
    topics:[{...topic,review_requested:true}],tasks:[{
      id:'task',topic_id:topic.id,plan_date:'2026-12-05',exam:topic.exam,subject:topic.subject,title:'Pekiştirme',
      planned_minutes:20,progress:0,study_type:'Aralıklı tekrar',priority:'low',steps:[],position:0,weight_override:null,
      resource:'',difficulty:'medium',completion_criteria:'',revision:1,notes:'',created_at:topic.updated_at,updated_at:topic.updated_at,
    }]};
  await page.clock.setFixedTime(new Date(topic.updated_at));
  await page.route('**/api/state', route=>route.fulfill({json:state}));
  let writes=0;
  await page.route('**/api/command', route=>{writes++;return route.abort()});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Ana gezinme'}).getByRole('button',{name:'Konularım'}).click();
  const calendar=page.getByRole('region',{name:'Tekrar takvimi'});
  await expect(calendar.getByRole('listitem')).toHaveCount(1);
  await expect(calendar).toContainText('Aralıklı tekrar');
  await expect(calendar).toContainText('5 Ara · 20 dk');
  await page.getByRole('button',{name:/Tekrar listem/}).click();
  await expect(page.getByRole('button',{name:topic.name+' için tekrar planla'})).toHaveCount(0);
  await page.setViewportSize({width:320,height:780});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await calendar.getByRole('button',{name:topic.name+' tekrar görevini aç'}).click();
  await expect(page.getByLabel('Plan tarihi')).toHaveValue('2026-12-05');
  await expect(page.locator('[data-task-id="task"]')).toBeFocused();
  expect(writes).toBe(0);
});
