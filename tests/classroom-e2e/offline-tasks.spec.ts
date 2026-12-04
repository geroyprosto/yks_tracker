import {randomUUID} from 'node:crypto';
import {expect, test, type BrowserContext, type Page} from '@playwright/test';
import {DEMO_STUDENT_IDS} from '../../src/lib/classroom/demo-seed';
import type {AppState} from '../../src/lib/domain/types';

test.use({serviceWorkers: 'allow', viewport: {width: 360, height: 800}, isMobile: true, hasTouch: true});

const day = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Istanbul'}).format(new Date());

async function signIn(context: BrowserContext, origin: string, student: number) {
  await expect(await context.request.post('/api/demo', {
    headers: {Origin: origin}, data: {account_id: DEMO_STUDENT_IDS[student]},
  })).toBeOK();
}

async function tasks(context: BrowserContext) {
  const response = await context.request.get('/api/state');
  await expect(response).toBeOK();
  const state: AppState = await response.json();
  return state.tasks;
}

async function prepareDevice(page: Page) {
  await page.goto('/');
  await page.getByRole('button', {name: 'Menüyü aç'}).click();
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Ayarlar', exact: true}).click();
  await page.getByRole('button', {name: 'Genel ayarlar'}).click();
  await page.getByRole('button', {name: 'Hesap', exact: true}).click();
  await page.getByRole('button', {name: 'Bu cihazda etkinleştir'}).click();
  await expect(page.getByText('Çevrimdışı kullanıma hazır.', {exact: false})).toBeVisible();
}

async function phoneNetwork(context: BrowserContext) {
  let offline = false;
  // Also cut requests from newly started service workers across page closures.
  await context.route('**/*', route => offline ? route.abort('internetdisconnected') : route.continue());
  return async (disconnected: boolean) => {
    offline = disconnected;
    await context.setOffline(offline);
  };
}

async function addOfflineTask(page: Page, title: string) {
  await page.getByText('Görev ekle', {exact: true}).click();
  await page.getByLabel('Görev adı').fill(title);
  await page.getByLabel('Plan tarihi').fill(day());
  await page.getByRole('button', {name: 'Cihaza kaydet'}).click();
  await expect(page.getByText(title, {exact: true})).toBeVisible();
}

test('phone preserves new and completed tasks across an offline reopen and syncs on the next online launch', async ({page, context, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const original = 'Adımlı görev ' + randomUUID().slice(0, 8);
  const added = 'Çevrimdışı görev ' + randomUUID().slice(0, 8);
  await signIn(context, origin, 27);
  await expect(await context.request.post('/api/command', {headers: {Origin: origin}, data: {
    type: 'task.create', request_id: randomUUID(), payload: {
      title: original, plan_date: day(), steps: [{id: randomUUID(), title: 'İlk adım', completed: false}],
    },
  }})).toBeOK();
  const initial = (await tasks(context)).find(task => task.title === original)!;
  expect(initial.steps).toHaveLength(1);
  const setOffline = await phoneNetwork(context);
  await prepareDevice(page);
  await setOffline(true);
  await page.reload();
  await addOfflineTask(page, added);
  for (const name of [original, added]) {
    await page.getByRole('button', {name: name + ' görevini tamamla', exact: true}).click();
    await expect(page.getByRole('listitem').filter({has: page.getByText(name, {exact: true})})).toContainText('Tamamlandı');
  }
  await page.close();
  const reopened = await context.newPage();
  const cold = await reopened.goto('/');
  expect(cold?.fromServiceWorker()).toBe(true);
  await expect(reopened.getByText(added, {exact: true})).toBeVisible();
  await expect(reopened.locator('#queue-status')).toContainText(/bekliyor/i);
  expect(await reopened.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const beforeSync = await tasks(context);
  expect(beforeSync.some(task => task.title === added)).toBe(false);
  expect(beforeSync.find(task => task.id === initial.id)?.steps[0].completed).toBe(false);

  await reopened.close();
  await setOffline(false);
  const online = await context.newPage();
  await online.goto('/');
  await expect.poll(async () => {
    const saved = await tasks(context);
    return {
      added: saved.filter(task => task.title === added).map(task => task.progress),
      original: saved.find(task => task.id === initial.id),
    };
  }, {timeout: 20000}).toMatchObject({
    added: [1], original: {revision: initial.revision + 1, progress: 1, steps: [{completed: true}]},
  });
  await online.reload();
  await expect(online.getByRole('button', {name: 'Menüyü aç'})).toBeVisible();
  expect((await tasks(context)).filter(task => task.title === added)).toHaveLength(1);
});

test('a lost successful response retries the same offline create without duplicating the saved task', async ({page, context, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const title = 'Yanıtı kaybolan görev ' + randomUUID().slice(0, 8);
  await signIn(context, origin, 28);
  const setOffline = await phoneNetwork(context);
  await prepareDevice(page);
  await setOffline(true);
  await page.reload();
  await addOfflineTask(page, title);
  const requestIds: string[] = [];
  let savedAtServer = false;
  await context.route('**/api/offline-tasks', async route => {
    const input = route.request().postDataJSON();
    if (input.type !== 'create' || input.title !== title) return route.fallback();
    requestIds.push(input.request_id);
    if (requestIds.length !== 1) return route.fallback();
    const reply = await route.fetch();
    savedAtServer = reply.ok();
    await route.abort('connectionreset');
  });
  await setOffline(false);
  await expect.poll(() => savedAtServer).toBe(true);
  await expect.poll(() => requestIds.length, {timeout: 20000}).toBeGreaterThan(1);
  expect(new Set(requestIds).size).toBe(1);
  await expect(page.getByRole('button', {name: 'Menüyü aç'})).toBeVisible();
  await expect.poll(async () => (await tasks(context)).filter(task => task.title === title).length).toBe(1);
  await setOffline(true);
  await page.reload();
  await expect(page.getByText(title, {exact: true})).toBeVisible();
  await expect(page.locator('#queue-status')).not.toContainText(/\d+ işlem bu cihazda bekliyor/);
});

test('the next student on a shared phone cannot see or send the first student’s queued task', async ({page, context, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const title = 'Önceki hesabın görevi ' + randomUUID().slice(0, 8);
  await signIn(context, origin, 29);
  const setOffline = await phoneNetwork(context);
  await prepareDevice(page);
  await setOffline(true);
  await page.reload();
  await addOfflineTask(page, title);
  await page.close();
  await setOffline(false);
  await signIn(context, origin, 30);
  const another = await context.newPage();
  await prepareDevice(another);
  await setOffline(true);
  await another.reload();
  await expect(another.getByRole('heading', {name: 'Çevrimdışı çalışma alanım'})).toBeVisible();
  await expect(another.getByText(title, {exact: true})).toHaveCount(0);
  expect((await tasks(context)).some(task => task.title === title)).toBe(false);
});

test('a concurrent task edit remains intact until the student reapplies an offline completion', async ({page, context, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const title = 'İki cihazlı görev ' + randomUUID().slice(0, 8);
  await signIn(context, origin, 26);
  const command = (type: string, payload: Record<string, unknown>) => context.request.post('/api/command', {
    headers: {Origin: origin}, data: {type, request_id: randomUUID(), payload},
  });
  await expect(await command('task.create', {title, plan_date: day()})).toBeOK();
  const original = (await tasks(context)).find(task => task.title === title)!;
  const setOffline = await phoneNetwork(context);
  await prepareDevice(page);
  await setOffline(true);
  await page.reload();
  await page.getByRole('button', {name: title + ' görevini tamamla', exact: true}).click();
  const updated = title + ' güncellendi';
  await expect(await command('task.update', {id: original.id, expected_revision: original.revision, title: updated})).toBeOK();
  await setOffline(false);
  await expect(page.locator('#sync-errors').getByRole('button', {name: 'Güncel sürüme uygula'})).toBeVisible();
  expect((await tasks(context)).find(task => task.id === original.id)).toMatchObject({title: updated, progress: 0});
  await page.getByRole('button', {name: 'Güncel sürüme uygula'}).click();
  await expect.poll(async () => (await tasks(context)).find(task => task.id === original.id))
    .toMatchObject({title: updated, progress: 1, revision: original.revision + 2});
});

test('the open dashboard keeps task details when the phone disconnects before saving', async ({page, context, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  const title = 'Bağlantısı kesilen form ' + randomUUID().slice(0, 8);
  await signIn(context, origin, 25);
  const setOffline = await phoneNetwork(context);
  await prepareDevice(page);
  await page.getByRole('button', {name: 'Menüyü aç'}).click();
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Görevlerim', exact: true}).click();
  await page.getByRole('button', {name: 'Görev ekle', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Yeni görev'});
  await dialog.getByLabel('Görev başlığı').fill(title);
  await dialog.getByLabel('Planlanan net dakika').fill('55');
  await dialog.getByRole('button', {name: /Ders \(isteğe bağlı\)/}).click();
  const course = dialog.getByRole('region', {name: 'TYT', exact: true}).getByRole('button').first();
  const subject = await course.innerText();
  await course.click();
  await dialog.getByLabel('Öncelik').selectOption('high');
  await setOffline(true);
  await dialog.getByRole('button', {name: 'Görevi kaydet'}).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name: title + ' görevini tamamla', exact: true}).click();
  expect((await tasks(context)).some(task => task.title === title)).toBe(false);
  await page.reload();
  await expect(page.getByRole('listitem').filter({has: page.getByText(title, {exact: true})})).toContainText('Tamamlandı');
  await setOffline(false);
  await expect.poll(async () => (await tasks(context)).filter(task => task.title === title))
    .toMatchObject([{progress: 1, planned_minutes: 55, exam: 'TYT', subject, course_id: expect.any(String), priority: 'high'}]);
});
