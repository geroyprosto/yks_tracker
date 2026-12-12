import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState, type ExamRecord, type Topic} from '../../src/lib/domain/types';
import {previewExams, previewExamFormats} from '../../src/lib/exam-preview';

const stamp = '2026-12-10T09:00:00Z';
const [sample] = previewExams('2026-12-10', stamp, 'fixture-');
const latest: ExamRecord = {...sample, id: '00000000-0000-4000-8000-000000000001', name: 'Kış denemesi',
  exam_date: '2026-12-09', notes: 'İlk notum', total_net: null, total_net_source: null,
  results: [{section_key: 'matematik', correct: 31, wrong: 6, blank: 3, net: 29.5},
    {section_key: 'fizik', correct: 5, wrong: 0, blank: 2, net: 5}]};
const topic: Topic = {id: 'topic-1', exam: 'TYT', subject: 'Matematik', name: 'Üslü sayılar',
  notes: '', source: '', mastery: 2, parent_id: null, next_step: '', review_requested: false, revision: 1, updated_at: stamp};

async function openReview(page: Page) {
  const state: AppState = {...emptyState(true), authenticated: true, server_now: stamp, exam_formats: previewExamFormats,
    topics: [topic, {...topic, id: 'topic-2', exam: 'AYT', name: 'Türev'}],
    exams: [{...latest, id: 'prior', name: 'Önceki deneme', exam_date: '2026-11-16',
      results: [{section_key: 'matematik', correct: 32, wrong: 3, blank: 5, net: 31.25}]},
      {...sample, id: 'net', name: 'Net kaydı', exam_date: '2026-12-01'}, {...latest}]};
  const writes: Record<string, unknown>[] = [];
  await page.clock.setFixedTime(new Date(stamp));
  await page.route('**/api/state', route => route.fulfill({json: state}));
  await page.route('**/api/command', route => {
    const command = route.request().postDataJSON();
    writes.push(command);
    const result = state.exams.find(row => row.id === command.payload.id)!;
    result.notes = command.payload.notes;
    result.revision++;
    return route.fulfill({json: {ok: true, id: result.id, request_id: command.request_id, replayed: false}});
  });
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Sınav Sonuçları', exact: true}).click();
  const monthly = page.getByRole('tab', {name: 'Aylık görünüm'});
  await monthly.focus();
  await monthly.press('End');
  await expect(page.getByRole('tab', {name: 'Yanlış ve boşlar'})).toBeFocused();
  return {writes, panel: page.getByRole('tabpanel', {name: 'Yanlış ve boşlar'})};
}

test('review preserves missing counts, compares compatible answers and opens only the chosen topic', async ({page}) => {
  const {writes, panel} = await openReview(page);
  await expect(panel.getByRole('combobox', {name: 'İncelenen deneme'})).toHaveValue(latest.id);
  await expect(panel.getByRole('button', {name: /Temel Matematik.*6 yanlış.*3 boş/})).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toContainText('3 yanlış · 5 boş');
  await expect(panel).toContainText('Yanlış sayın 3 arttı, boş sayın 2 azaldı.');
  await expect(panel).toContainText('7 dersin verisi eksik');
  const topicPick = panel.getByRole('combobox', {name: 'Temel Matematik için tekrar konusu'});
  await expect(topicPick.getByRole('option')).toHaveCount(2);
  const jump = panel.getByRole('button', {name: 'Konularım’da aç'});
  await expect(jump).toBeDisabled();
  await topicPick.selectOption(topic.id);
  await page.setViewportSize({width: 360, height: 800});
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await jump.click();
  await expect(page.locator('.topic-name')).toHaveText([topic.name]);
  expect(writes).toHaveLength(0);
});

test('net-only records do not invent mistakes and a note update preserves the exam results', async ({page}) => {
  const {writes, panel} = await openReview(page);
  await panel.getByRole('combobox', {name: 'İncelenen deneme'}).selectOption('net');
  await expect(panel).toContainText('Yalnızca netten');
  await expect(panel.getByRole('button', {name: /0 yanlış/})).toHaveCount(0);
  await page.getByRole('button', {name: 'Kış denemesi sonucunu incele'}).click();
  await panel.getByRole('button', {name: 'Notu düzenle'}).click();
  const dialog = page.getByRole('dialog', {name: 'Deneme notu'});
  await expect(dialog.getByLabel('Tekrar notların')).toHaveValue('İlk notum');
  await dialog.getByLabel('Tekrar notların').fill('İlk notum\nİşaret hatasını kontrol et.');
  await dialog.getByRole('button', {name: 'Notu kaydet'}).click();
  await expect(dialog).not.toBeVisible();
  await expect(panel).toContainText('İşaret hatasını kontrol et.');
  expect(writes).toHaveLength(1);
  expect(writes[0].type).toBe('exam.update');
  expect(writes[0].payload).toEqual({id: latest.id, expected_revision: 1, notes: 'İlk notum\nİşaret hatasını kontrol et.'});
});
