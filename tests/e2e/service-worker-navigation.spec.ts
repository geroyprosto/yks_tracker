import {expect, test, type Page} from '@playwright/test';

test.use({serviceWorkers: 'allow'});

async function openControlledDashboard(page: Page) {
  await page.goto('/');
  const name = (page.viewportSize()?.width ?? 1440) <= 760 ? 'Mobil gezinme' : 'Ana gezinme';
  await expect(page.getByRole('navigation', {name})).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
}

test('a transient first navigation failure recovers before showing the offline page', async ({page, context}) => {
  await openControlledDashboard(page);
  let attempts = 0;
  await context.route(url => url.searchParams.get('connection-test') === 'first-open', route => {
    if (!route.request().serviceWorker()) return route.continue();
    attempts++;
    return attempts === 1 ? route.abort('connectionreset') : route.continue();
  });

  const response = await page.goto('/?connection-test=first-open');

  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole('navigation', {name: 'Ana gezinme'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Şu an çevrimdışısın.'})).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('an offline navigation returns to its original URL automatically when the connection returns', async ({page, context}, testInfo) => {
  await openControlledDashboard(page);
  const target = '/?connection-test=offline#retained';
  await context.setOffline(true);
  const response = await page.goto(target);

  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole('heading', {name: 'Şu an çevrimdışısın.'})).toBeVisible();
  await expect(page.locator('#retry')).toHaveAttribute('href', /\?connection-test=offline#retained$/);
  await page.screenshot({path: testInfo.outputPath('offline.png'), fullPage: true});

  await context.setOffline(false);

  await expect(page.getByRole('navigation', {name: 'Ana gezinme'})).toBeVisible({timeout: 15_000});
  await expect(page).toHaveURL(/\/\?connection-test=offline#retained$/);
  await page.screenshot({path: testInfo.outputPath('recovered.png'), fullPage: true});
});

test('a reachable-network failure shows a truthful message and recovers without manual refresh', async ({page, context}) => {
  await openControlledDashboard(page);
  let unavailable = true;
  let failedRequests = 0;
  let documentLoads = 0;
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads++;
  });
  await context.route(url => url.searchParams.get('connection-test') === 'unavailable', route => {
    if (unavailable) {
      failedRequests++;
      return route.abort('connectionreset');
    }
    return route.continue();
  });

  await page.goto('/?connection-test=unavailable#retained');
  await expect(page.getByRole('heading', {name: 'Siteye şu an ulaşılamıyor.'})).toBeVisible();
  await expect.poll(() => failedRequests).toBeGreaterThan(3);
  expect(documentLoads).toBe(1);

  unavailable = false;

  await expect(page.getByRole('navigation', {name: 'Ana gezinme'})).toBeVisible({timeout: 15_000});
  await expect(page).toHaveURL(/\/\?connection-test=unavailable#retained$/);
  expect(documentLoads).toBe(2);
});

test('manual retry reloads the attempted page even when its URL contains a fragment', async ({page, context}) => {
  await openControlledDashboard(page);
  let unavailable = true;
  await context.route(url => url.searchParams.get('connection-test') === 'manual', route =>
    unavailable ? route.abort('connectionreset') : route.continue());
  await page.clock.install();
  await page.clock.pauseAt(new Date());

  await page.goto('/?connection-test=manual#retained');
  await expect(page.getByRole('heading', {name: 'Siteye şu an ulaşılamıyor.'})).toBeVisible();
  unavailable = false;
  const reload = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
  await page.getByRole('link', {name: 'Yeniden dene'}).click();
  await reload;
  // Only the offline retry timer needs to be frozen. Hydration needs a running clock.
  await page.clock.resume();

  await expect(page.getByRole('navigation', {name: 'Ana gezinme'})).toBeVisible();
  await expect(page).toHaveURL(/\/\?connection-test=manual#retained$/);
});

const offlineCopy = {
  version: 1, owner: 'example-student', savedAt: '2026-11-25T10:00:00Z',
  tasks: [
    {title: 'Geçen haftanın tekrarı', date: '2026-11-18', subject: 'Matematik', progress: 1},
    {title: 'Dünkü tekrar', date: '2026-11-24', subject: 'Türkçe', progress: 1},
    {title: 'Sabah tekrarı', date: '2026-11-25', subject: 'Fizik', progress: 1},
    {title: 'Fonksiyon soruları', date: '2026-11-25', subject: 'Matematik', progress: 0.5},
    {title: 'Paragraf soruları', date: '2026-11-25', subject: 'Türkçe', progress: 0},
    {title: 'Yarınki tekrar', date: '2026-11-26', subject: 'Matematik', progress: 0},
  ],
  topics: [
    {name: 'Kuvvet ve hareket', subject: 'Fizik', mastery: 2},
    {name: 'Denklemler', subject: 'Matematik', mastery: 0},
  ],
  exams: [{name: 'Kasım denemesi', date: '2026-11-22', net: 64.75}],
};

test('an offline phone displays each study section and clears the screen after an account switch', async ({page, context, baseURL}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openControlledDashboard(page);
  await context.addCookies([{name: 'yksim-offline-owner', value: offlineCopy.owner, url: baseURL!}]);
  await page.addInitScript(copy => localStorage.setItem('yksim-offline-study-v1', JSON.stringify(copy)), offlineCopy);
  await context.setOffline(true);
  await page.goto('/offline.html');

  await expect(page.getByRole('heading', {name: 'Çevrimdışı çalışma alanım'})).toBeVisible();
  await expect(page.locator('#stamp')).toHaveAttribute('datetime', offlineCopy.savedAt);
  await expect(page.locator('#records li strong')).toHaveText([
    'Fonksiyon soruları', 'Paragraf soruları', 'Sabah tekrarı',
    'Yarınki tekrar', 'Dünkü tekrar', 'Geçen haftanın tekrarı',
  ]);
  await expect(page.getByText('Matematik · %50 tamamlandı')).toBeVisible();
  await page.getByRole('button', {name: 'Konular'}).click();
  await expect(page.getByText('Kuvvet ve hareket')).toBeVisible();
  await expect(page.getByText('Konu anlatımı tamamlandı')).toBeVisible();
  const search = page.getByRole('searchbox', {name: 'Ders veya konu ara'});
  await search.fill('FİZİK');
  await expect(page.locator('#records li strong')).toHaveText(['Kuvvet ve hareket']);
  await search.fill('denklem');
  await expect(page.locator('#records li strong')).toHaveText(['Denklemler']);
  await page.getByRole('button', {name: 'Denemeler'}).click();
  await expect(page.getByText('64,75 net')).toBeVisible();

  await page.goto('/classroom');
  await expect(page.getByRole('heading', {name: 'Şu an çevrimdışısın.'})).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  await page.goto('/?page=exams');
  await expect(page.getByText('Kasım denemesi')).toBeVisible();
  await context.addCookies([{name: 'yksim-offline-owner', value: 'other-student', url: baseURL!}]);
  await expect(page.locator('#workspace')).toBeHidden();
  await expect(page.getByText('Kasım denemesi')).toHaveCount(0);
  await expect(page.locator('#setup')).toBeVisible();
});

test('a malformed device copy falls back to the connection instructions', async ({page, context, baseURL}) => {
  await openControlledDashboard(page);
  await context.addCookies([{name: 'yksim-offline-owner', value: offlineCopy.owner, url: baseURL!}]);
  await page.addInitScript(copy => localStorage.setItem('yksim-offline-study-v1', JSON.stringify(copy)), {
    ...offlineCopy, exams: [{...offlineCopy.exams[0], date: 'unknown'}],
  });
  await context.setOffline(true);
  await page.goto('/');
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  await expect(page.getByText('Fonksiyon soruları')).toHaveCount(0);
});
