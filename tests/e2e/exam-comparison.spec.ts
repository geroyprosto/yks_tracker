import {expect, test, type Page} from '@playwright/test';
import {emptyState, type ExamRecord} from '../../src/lib/domain/types';
import {previewExams, previewExamFormats} from '../../src/lib/exam-preview';

const now = '2026-09-24T09:00:00.000Z';
const records = previewExams('2026-09-24', now, 'test-');

async function openExams(page: Page, exams: ExamRecord[]) {
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/api/state', route => route.fulfill({json: {
    ...emptyState(true), authenticated: true, server_now: now, exams, exam_formats: previewExamFormats,
  }}));
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Sınav Sonuçları', exact: true}).click();
}

test('students can change the earlier exam without filling missing subject nets with zero', async ({page}) => {
  const prior = {...records[2], results: [], total_net_source: 'reported' as const, reported_total_net: records[2].total_net};
  await openExams(page, [records[0], records[1], prior, records[3]]);
  const tab = page.getByRole('tab', {name: 'Ayrıntılı analiz'});
  await tab.click();
  const table = page.getByRole('table', {name: 'Denemelerin net farkları'});
  const row = table.getByRole('row').filter({hasText: 'Türkçe'});
  await expect(row.getByRole('cell')).toHaveText(['—', '30', '—']);
  const selector = page.getByRole('combobox', {name: 'Karşılaştırılan deneme'});
  await selector.selectOption(records[0].id);
  await expect(row.getByRole('cell')).toHaveText(['24', '30', '+6']);
  await expect(page.locator('.exam-chart-summary strong').nth(1)).toHaveText('+' + (records[3].total_net! - records[0].total_net!));
  await page.setViewportSize({width: 360, height: 800});
  await expect(table).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('combobox', {name: 'Gösterim'}).selectOption('week');
  await expect(table).toHaveCount(0);
});

test('monthly drilldown retains the month, subject and question count in graph, tooltip data and comparison', async ({page}) => {
  function branch(id: string, date: string, label: string, questions: number, net: number): ExamRecord {
    const format = previewExamFormats.find(item => item.code === 'BRANCH')!;
    return {...records[0], id, name: id, exam_date: date, format_code: 'BRANCH',
      format_snapshot: {...format, total_questions: questions, sections: [{key: 'branch', label, question_count: questions}]},
      results: [{section_key: 'branch', correct: null, wrong: null, blank: null, net}], total_net: net};
  }
  await openExams(page, [
    records[3],
    branch('Ağustos ilk', '2026-08-14', 'Fizik', 10, 8),
    branch('Ağustos son', '2026-08-25', 'Fizik', 10, 0),
    branch('Uzun deneme', '2026-08-25', 'Fizik', 20, 19),
    branch('Diğer ders', '2026-08-25', 'Kimya', 10, 5),
    branch('Eylül ilk', '2026-09-03', 'Fizik', 10, 6),
  ]);
  await page.getByRole('button', {name: 'Önceki ay'}).click();
  await page.getByRole('combobox', {name: 'Deneme türü'}).selectOption('BRANCH');
  await page.getByRole('combobox', {name: 'Branş', exact: true}).selectOption({label: 'Fizik · 10 soru'});
  await expect(page.locator('.monthly-exam-summary strong')).toHaveText(['0', '-8', '2 deneme']);
  await page.locator('.monthly-exam-plot-desktop [data-chart-point]').last().focus();
  await expect(page.getByRole('tooltip')).toContainText('Ağustos son');
  await expect(page.getByRole('tooltip')).not.toContainText('Uzun deneme');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Tüm analiz'}).click();
  await expect(page.getByRole('tab', {name: 'Ayrıntılı analiz'})).toBeFocused();
  const panel = page.getByRole('tabpanel', {name: 'Ayrıntılı analiz'});
  await expect(panel.getByRole('combobox', {name: 'Tür', exact: true})).toHaveValue('BRANCH');
  await expect(panel.getByRole('combobox', {name: 'Ders', exact: true}).locator('option:checked')).toHaveText('Fizik · 10 soru');
  await expect(panel.getByLabel('Başlangıç')).toHaveValue('2026-08-01');
  await expect(panel.getByLabel('Bitiş')).toHaveValue('2026-08-31');
  await expect(panel.locator('.exam-chart-summary strong')).toHaveText(['0', '-8', '2']);
  await expect(panel.getByRole('table').getByRole('cell')).toHaveText(['8', '0', '-8']);
  await panel.getByLabel('Bitiş').fill('2026-07-31');
  await expect(panel.getByRole('alert')).toHaveText('Bitiş tarihi başlangıçtan önce olamaz.');
  await expect(panel.getByRole('table')).toHaveCount(0);
});
