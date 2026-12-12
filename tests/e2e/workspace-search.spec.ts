import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState, type Task, type Topic} from '../../src/lib/domain/types';

const now = '2026-12-12T15:30:00.000Z';
const task: Task = {id:'task', title:'Işık ve gölge', plan_date:'2026-12-14', subject:'Fizik', exam:'TYT',
  planned_minutes:90, progress:0.5, priority:'high', position:0, steps:[], topic_id:null, resource:'',
  completion_criteria:'', difficulty:'hard', weight_override:null, notes:'gizli bilgi', study_type:'Tekrar',
  revision:2, created_at:now, updated_at:now};
const topic: Topic = {id:'topic', name:'Işığın Kırılması', exam:'AYT', subject:'Fizik', mastery:1,
  source:'', parent_id:null, review_requested:false, next_step:'', revision:1, notes:'gizli not', updated_at:now};

async function open(page: Page) {
  const state: AppState = {...emptyState(true), authenticated:true, server_now:now,
    tasks:[task, {...task, id:'expired', title:'Silinmiş görev', plan_date:'2026-12-05'}],
    topics:[topic, {...topic, id:'other', name:'Ses'}, {...topic, id:'hidden', exam:'TYT', subject:'Tarih', name:'Gizli başlık'}]};
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state', route => route.fulfill({json:state}));
  await page.goto('/');
  await expect(page.getByRole('button', {name:'Çalışma alanında ara'})).toBeVisible();
}

test('search opens a specific date and topic with the keyboard without leaking hidden data', async ({page}) => {
  await open(page);
  const input = page.getByRole('combobox', {name:'Arama'});
  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  for (const q of ['gizli', 'silinmis']) {
    await input.fill(q);
    await expect(page.getByRole('option')).toHaveCount(0);
  }
  await input.fill('golge fizik');
  await input.press('Enter');
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(task.plan_date);
  await expect(page.locator('[data-task-id="task"]')).toBeFocused();
  await page.keyboard.press('Control+k');
  await input.fill('fizik');
  const list = page.getByRole('listbox', {name:'Arama sonuçları'});
  await expect(list.getByRole('option')).toHaveCount(3);
  await input.press('ArrowDown');
  await expect(list.getByRole('option', {selected:true})).toContainText(topic.name);
  await input.press('Enter');
  await expect(page.getByRole('button', {name:topic.name, exact:true})).toBeFocused();
  await expect(page.getByRole('button', {name:'Ses', exact:true})).not.toBeVisible();
  await page.getByRole('button', {name:'Filtreleri temizle'}).click();
  await expect(page.getByRole('button', {name:'Ses', exact:true})).toBeVisible();
});

test('mobile weekly plan and search support taps, week changes and Escape', async ({page}) => {
  await page.setViewportSize({width:320,height:800});
  await open(page);
  const menu = page.getByRole('button', {name:'Menüyü aç'});
  await menu.click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  const search = page.getByRole('button', {name:'Çalışma alanında ara'});
  await search.click();
  await expect(page.getByRole('combobox', {name:'Arama'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await search.click();
  await page.getByRole('option', {name:'Görevlerim'}).click();
  const calendar = page.getByRole('region', {name:'Haftalık görev planı'});
  await calendar.getByRole('button', {name:'Sonraki hafta'}).click();
  await calendar.getByRole('button', {name:/14 Aralık Pazartesi/}).click();
  await expect(page.locator('[data-task-id="task"]')).toBeVisible();
  await expect(calendar.getByRole('status')).toContainText('1 sa 30 dk');
  await calendar.getByRole('button', {name:'Bugüne dön'}).click();
  await expect(page.getByLabel('Plan tarihi')).toHaveValue('2026-12-12');
  await expect(page.locator('[data-task-id="task"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
