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
