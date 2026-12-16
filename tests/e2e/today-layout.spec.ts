import {expect, test} from '@playwright/test';
import {emptyState, type AppState} from '../../src/lib/domain/types';

test('Today cards keep the requested order without horizontal overflow', async ({page}) => {
  const now = '2026-09-24T09:00:00.000Z';
  await page.clock.setFixedTime(new Date(now));
  const state: AppState = {...emptyState(true), authenticated: true, server_now: now};
  await page.route('**/api/state', route => route.fulfill({json: state}));
  await page.route('**/api/calendar/today', route => route.fulfill({json: {
    connected: true, date: '2026-09-24', timezone: 'Europe/Istanbul', refreshedAt: now,
    events: [{id: 'event-1', calendarId: 'primary', calendarName: 'private@example.com',
      title: 'Matematik', start: now, end: '2026-09-24T10:00:00.000Z', allDay: false,
      htmlLink: null, color: '#2952a3', continuesFromPreviousDay: false, continuesIntoNextDay: false}],
  }}));
  await page.goto('/');

  const left = page.locator('.today-primary-grid > .column').first();
  const right = page.locator('.today-primary-grid > .column').last();
  await expect(left.locator('.tasks-summary-card')).toBeVisible();
  await expect(left.locator('.today-rhythm-card')).toBeVisible();
  await expect(left.locator('.today-practice-card')).toHaveCount(0);
  await expect(right.locator('.yks-countdown-card + .today-practice-card')).toBeVisible();
  await expect(right.locator('.calendar-program-card')).toBeVisible();
  await expect(right.locator('.yks-countdown-card')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Son iki haftalık analiz'})).toHaveCount(0);
  await expect(page.locator('.monthly-exam-chart-card')).toHaveCount(0);
  await expect(page.getByRole('heading', {name: 'Zamanını nasıl paylaştın?'})).toHaveCount(0);
  await expect(right.getByRole('heading', {name: 'Soru ve testlerin'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Konu pusulası'})).toHaveCount(0);
  await expect(page.getByRole('heading', {name: 'Deneme gelişimin', exact: true})).toHaveCount(0);
  await expect(page.getByText('private@example.com')).toHaveCount(0);

  for (const width of [1440, 1152, 1024, 900, 768, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        const rect = element.getBoundingClientRect();
        return {top: rect.top + scrollY, bottom: rect.bottom + scrollY};
      };
      return {
        insights: box('.today-practice-card'),
        calendar: box('.calendar-program-card'), countdown: box('.yks-countdown-card'),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(boxes.insights.top, `${width}px: practice follows countdown`).toBeGreaterThanOrEqual(boxes.countdown.bottom);
    expect(boxes.countdown.top, `${width}px: countdown follows calendar`).toBeGreaterThanOrEqual(boxes.calendar.bottom);
    expect(boxes.overflow, `${width}px: horizontal overflow`).toBeLessThanOrEqual(1);
  }
});

test('Today skips reports and saved reports remain available through Analiz', async ({page}) => {
  const now = '2026-10-01T09:00:00.000Z';
  await page.clock.setFixedTime(new Date(now));
  await page.setViewportSize({width:320,height:800});
  await page.route('**/api/state',route=>route.fulfill({json:{...emptyState(true),authenticated:true,server_now:now}}));
  const analysisRequests: string[] = [];
  await page.route('**/api/analysis', route => {
    analysisRequests.push(route.request().method());
    return route.fulfill({json: {
      ok: true, configured: false, limits: {monthly_requests: 4}, used: {requests: 0, estimated_cost_usd: null},
      reports: [{id: 'report-1', start_date: '2026-09-18', end_date: '2026-10-01', created_at: now,
        status: 'completed', stale: true, body: 'Kaydedilmiş çalışma özeti.'}],
    }});
  });
  const writes:string[] = [];
  await page.route('**/api/command',route=>{ writes.push(route.request().method()); return route.abort(); });
  await page.goto('/');
  await expect(page.locator('.today-practice-card')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Raporu aç'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Menüyü aç', exact: true}).click();
  expect(analysisRequests).toEqual([]);
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Analiz'}).press('Enter');
  const report = page.getByTestId('report-card');
  await report.locator('summary').click();
  await expect(report.getByText('Kaydedilmiş çalışma özeti.')).toBeVisible();
  expect(writes).toEqual([]);
});


