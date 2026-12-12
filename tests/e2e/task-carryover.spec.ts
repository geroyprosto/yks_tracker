import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState, type Task} from '../../src/lib/domain/types';
import {defaultModules, emptyEducation} from '../../src/lib/education';

const monday = '2026-09-28';
const tuesday = '2026-09-29';
const wednesday = '2026-09-30';
const sunday = '2026-09-27';
const stamp = '2026-09-28T09:00:00.000Z';
type TaskCommand = {request_id: string; type: string; payload: Record<string, unknown>};

function commandReceipt(command: TaskCommand, state: AppState,
  id = typeof command.payload.id === 'string' ? command.payload.id : command.request_id) {
  return {ok: true, id, request_id: command.request_id, replayed: false, state};
}

function task(id: string, title: string, plan_date: string, progress: number, position = 0): Task {
  return {id, title, plan_date, exam: null, subject: null, topic_id: null, resource: '', completion_criteria: '',
    planned_minutes: 40, difficulty: 'medium', progress, weight_override: null, priority: 'normal', position,
    notes: '', study_type: 'Tekrar', steps: [], revision: 1, created_at: stamp, updated_at: stamp};
}

async function openTasks(page: Page, state: AppState) {
  await page.route('**/api/state', route => route.fulfill({json: {...state, server_now: stamp}}));
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1440) <= 760) {
    await page.getByRole('button', {name: 'Menüyü aç', exact: true}).click();
  }
  await page.getByRole('navigation', {name: 'Ana gezinme'}).getByRole('button', {name: 'Görevlerim', exact: true}).click();
}

for (const view of ['Tamamlananlar']) {
test(`creating from ${view} uses today and preserves fields removed from the edit form`, async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [{...task('existing', 'Eski görev', tuesday, 0.4), resource: 'Kaynak 1', weight_override: 12}];
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command: TaskCommand = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.create') {
      const position = state.tasks.filter(item => item.plan_date === command.payload.plan_date).length;
      state.tasks.push({...task(command.request_id, String(command.payload.title), String(command.payload.plan_date), 0, position),
        ...command.payload});
    }
    if (command.type === 'task.update') {
      state.tasks = state.tasks.map(item => item.id === command.payload.id
        ? {...item, ...command.payload, revision: item.revision + 1} : item);
    }
    return route.fulfill({json: commandReceipt(command, state)});
  });
  await openTasks(page, state);
  await page.getByLabel('Plan tarihi').fill(monday);
  await page.getByRole('tab', {name: view}).click();
  await expect(page.getByRole('combobox', {name: 'Görev durumu'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Görev ekle', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Yeni görev'});
  for (const label of ['Tarih', 'Kaynak / test / sayfa', 'İlerleme (%)', 'Özel ağırlık (isteğe bağlı)']) {
    await expect(dialog.getByLabel(label, {exact: true})).toHaveCount(0);
  }
  await dialog.getByLabel('Görev başlığı').fill('Salı görevi');
  await dialog.getByRole('button', {name: 'Görevi kaydet'}).click();
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toMatchObject({type: 'task.create', payload: {title: 'Salı görevi', plan_date: tuesday}});
  for (const field of ['resource', 'progress', 'weight_override']) expect(commands[0].payload).not.toHaveProperty(field);
  await expect(page.getByRole('tab', {name: 'Bugün'})).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(tuesday);
  await expect(page.getByRole('combobox', {name: 'Görev durumu'})).toHaveValue('all');

  await page.getByRole('button', {name: 'Eski görev düzenle'}).click();
  const edit = page.getByRole('dialog', {name: 'Görevi düzenle'});
  await edit.getByLabel('Görev başlığı').fill('Düzenlenen görev');
  await edit.getByRole('button', {name: 'Görevi kaydet'}).click();
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[1]).toMatchObject({type: 'task.update', payload: {id: 'existing', title: 'Düzenlenen görev'}});
  for (const field of ['plan_date', 'resource', 'progress', 'weight_override']) expect(commands[1].payload).not.toHaveProperty(field);
});
}

test('task form saves on the selected future day and keeps that day visible', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.create') {
      state.tasks.push(task('created', String(command.payload.title), String(command.payload.plan_date), 0));
    }
    return route.fulfill({json: commandReceipt(command, state, 'created')});
  });
  await openTasks(page, state);

  await page.getByLabel('Plan tarihi').fill(wednesday);
  await page.getByRole('button', {name: 'Görev ekle', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Yeni görev'});
  await dialog.getByLabel('Görev başlığı').fill('Çarşamba görevi');
  await dialog.getByRole('button', {name: 'Görevi kaydet'}).click();

  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toMatchObject({type: 'task.create', payload: {title: 'Çarşamba görevi', plan_date: wednesday}});
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(wednesday);
  await expect(page.locator('.task-item h3')).toHaveText(['Çarşamba görevi']);
});

test('clearing the plan date filter creates a task for today', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.create') {
      state.tasks.push(task('created-after-clear', String(command.payload.title), String(command.payload.plan_date), 0));
    }
    return route.fulfill({json: commandReceipt(command, state, 'created-after-clear')});
  });
  await openTasks(page, state);

  const planDate = page.getByLabel('Plan tarihi');
  await planDate.fill(wednesday);
  await planDate.fill('');
  await page.getByRole('button', {name: 'Görev ekle', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Yeni görev'});
  await dialog.getByLabel('Görev başlığı').fill('Bugünün görevi');
  await dialog.getByRole('button', {name: 'Görevi kaydet'}).click();

  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toMatchObject({type: 'task.create', payload: {title: 'Bugünün görevi', plan_date: tuesday}});
  await expect(planDate).toHaveValue(tuesday);
  await expect(page.locator('.task-item h3')).toHaveText(['Bugünün görevi']);
});

test('task can be deleted from its edit dialog after confirmation', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-28T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [task('delete-me', 'Silinecek görev', monday, 0), task('keep-me', 'Kalacak görev', monday, 0, 1)];
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.delete') state.tasks = state.tasks.filter(item => item.id !== command.payload.id);
    return route.fulfill({json: commandReceipt(command, state)});
  });
  await openTasks(page, state);

  await page.getByRole('button', {name: 'Silinecek görev düzenle'}).click();
  await page.getByRole('dialog', {name: 'Görevi düzenle'}).getByRole('button', {name: 'Sil', exact: true}).click();
  const confirmation = page.getByRole('dialog', {name: 'Görevi sil'});
  await expect(confirmation).toContainText('Silinecek görev');
  await confirmation.getByRole('button', {name: 'Vazgeç'}).click();
  expect(commands).toHaveLength(0);
  await expect(page.locator('.task-item h3')).toHaveText(['Silinecek görev', 'Kalacak görev']);

  await page.getByRole('button', {name: 'Silinecek görev düzenle'}).click();
  await page.getByRole('dialog', {name: 'Görevi düzenle'}).getByRole('button', {name: 'Sil', exact: true}).click();
  await page.getByRole('dialog', {name: 'Görevi sil'}).getByRole('button', {name: 'Görevi sil'}).click();
  await expect(page.locator('.task-item h3')).toHaveText(['Kalacak görev']);
  expect(commands).toMatchObject([{type: 'task.delete', payload: {id: 'delete-me', expected_revision: 1}}]);
});

test('only recent high-priority tasks carry into today and retain their original expiry', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00Z'));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [
    task('normal-old', 'Eski normal görev', monday, 0),
    {...task('review-old', 'Otomatik tekrar', monday, 0), priority: 'low'},
    {...task('high-one', 'Öncelikli bir günlük', monday, 0.5), priority: 'high'},
    {...task('high-two', 'Öncelikli iki günlük', sunday, 0), priority: 'high'},
    {...task('high-expired', 'Süresi dolmuş öncelikli', '2026-09-26', 0), priority: 'high'},
    task('completed-old', 'Geçmiş tamamlanan', sunday, 1),
    task('today', 'Bugünün görevi', tuesday, 0),
    task('future', 'Gelecekteki görev', wednesday, 0),
  ];
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command: TaskCommand = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.update') state.tasks = state.tasks.map(item => item.id === command.payload.id
      ? {...item, ...command.payload, revision: item.revision + 1} : item);
    return route.fulfill({json: commandReceipt(command, state)});
  });
  await openTasks(page, state);
  await expect(page.getByRole('tab')).toHaveText(['Bugün', 'Tamamlananlar']);
  await expect(page.locator('.task-item h3')).toHaveText(['Bugünün görevi', 'Öncelikli bir günlük', 'Öncelikli iki günlük']);
  await expect(page.locator('[data-task-id="high-one"]')).toContainText('1 Eki tarihinde silinir');
  await expect(page.locator('[data-task-id="high-two"]')).toContainText('30 Eyl tarihinde silinir');
  await expect(page.locator('[data-task-id="high-two"]').getByRole('button', {name: /taşı/})).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button', {name: 'Öncelikli bir günlük görevini tamamla', exact: true}).click();
  await expect(page.locator('[data-task-id="high-one"]')).toHaveCount(0);
  expect(commands[0].payload).not.toHaveProperty('plan_date');
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();
  await page.getByTestId('completed-course').locator(':scope > summary').click();
  await expect(page.getByTestId('completed-task')).toHaveCount(2);
  await page.getByRole('tab', {name: 'Bugün'}).click();
  await page.getByLabel('Plan tarihi').fill(monday);
  await expect(page.locator('.task-item h3')).toHaveText(['Öncelikli bir günlük']);
  await page.getByLabel('Plan tarihi').fill(wednesday);
  await expect(page.locator('.task-item h3')).toHaveText(['Gelecekteki görev']);
});

test('completed course and task details start closed and expose only useful archive actions', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [{...task('completed-biology', 'Ekosistem ekolojisi pekiştirme', monday, 1),
    exam: 'TYT', subject: 'Biyoloji', resource: 'Ekosistem kaynak sayfası', notes: 'Tekrar notu',
    updated_at: '2026-09-29T08:00:00.000Z',
    steps: [{id: 'ecosystem-step', title: 'Ekosistem sorularını çöz', completed: true}]}];
  await openTasks(page, state);
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();

  const course = page.getByTestId('completed-course');
  await expect(course.locator(':scope > summary')).toContainText('TYT Biyoloji');
  await expect(course).not.toHaveAttribute('open');
  await expect(page.getByText('Ekosistem ekolojisi pekiştirme', {exact: true})).toHaveCount(0);
  await course.locator(':scope > summary').click();
  const completed = page.getByTestId('completed-task');
  await expect(completed).not.toHaveAttribute('open');
  await expect(completed.locator(':scope > summary')).toContainText('Plan: 28 Eyl 2026');
  await expect(completed.locator(':scope > summary')).not.toContainText('29 Eyl');
  await expect(completed.getByRole('button', {name: 'Tamamlamayı geri al'})).toHaveCount(0);
  await expect(completed.getByText('Ekosistem kaynak sayfası', {exact: true})).toHaveCount(0);
  await expect(completed.locator(':scope > summary .done')).toHaveCount(0);
  await expect(completed.locator(':scope > summary')).not.toContainText('%100');

  await completed.locator(':scope > summary').click();
  await expect(completed.getByRole('button', {name: 'Tamamlamayı geri al'})).toBeEnabled();
  await expect(completed.getByRole('button', {name: 'Ekosistem ekolojisi pekiştirme düzenle'})).toBeEnabled();
  await expect(completed.getByText('Ekosistem kaynak sayfası', {exact: true})).toBeVisible();
  await expect(completed.getByText('Tekrar notu', {exact: true})).toBeVisible();
  await expect(completed.getByRole('checkbox', {name: 'Ekosistem sorularını çöz'})).toBeChecked();
  await expect(completed.getByRole('button', {name: 'Çalışmaya başla'})).toHaveCount(0);
  await expect(completed.getByRole('button', {name: /taşı/})).toHaveCount(0);

  await course.locator(':scope > summary').click();
  await expect(page.getByTestId('completed-task')).toHaveCount(0);
});

test('completed groups keep TYT, AYT and course identities separate, including archived courses', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  const education = emptyEducation();
  education.can_commit = true;
  education.profile = {education_level: 'university', yks_goal: false, grade: null, department: 'İktisat',
    university_year: '1', yks_track: 'undecided', modules: {...defaultModules}, active_term_id: 'current-term',
    onboarding_completed_at: stamp, revision: 1};
  education.terms = [
    {id: 'current-term', academic_year: '2026–2027', name: 'Güz', starts_on: null, ends_on: null, archived: false, revision: 1, created_at: stamp},
    {id: 'previous-term', academic_year: '2025–2026', name: 'Bahar', starts_on: null, ends_on: null, archived: true, revision: 1, created_at: stamp},
  ];
  education.courses = [
    {id: 'current-course', term_id: 'current-term', name: 'Matematik', normalized_name: 'matematik', context: 'school', exam: null, archived: false, revision: 1, created_at: stamp, updated_at: stamp},
    {id: 'previous-course', term_id: 'previous-term', name: 'Matematik', normalized_name: 'matematik', context: 'school', exam: null, archived: true, revision: 1, created_at: stamp, updated_at: stamp},
  ];
  state.education = education;
  state.tasks = [
    {...task('tyt-one', 'TYT hücre tekrarı', monday, 1), exam: 'TYT', subject: 'Biyoloji'},
    {...task('tyt-two', 'TYT ekoloji tekrarı', tuesday, 1), exam: 'TYT', subject: 'Biyoloji'},
    {...task('ayt-one', 'AYT sistemler tekrarı', monday, 1), exam: 'AYT', subject: 'Biyoloji'},
    {...task('current-course-task', 'Güz matematik görevi', monday, 1), course_id: 'current-course', subject: 'Matematik'},
    {...task('previous-course-task', 'Bahar matematik görevi', sunday, 1), course_id: 'previous-course', subject: 'Matematik'},
    task('no-course-task', 'Derssiz tamamlanan görev', sunday, 1),
  ];
  await openTasks(page, state);
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();
  const groups = page.getByTestId('completed-course');
  await expect(groups).toHaveCount(5);
  const tyt = groups.filter({has: page.getByText('TYT Biyoloji', {exact: true})});
  await expect(tyt.locator(':scope > summary')).toContainText('2');
  await tyt.locator(':scope > summary').click();
  await expect(tyt.getByTestId('completed-task')).toHaveCount(2);
  await expect(tyt.getByText('TYT hücre tekrarı', {exact: true})).toBeVisible();
  await expect(tyt.getByText('AYT sistemler tekrarı', {exact: true})).toHaveCount(0);
  const ayt = groups.filter({has: page.getByText('AYT Biyoloji', {exact: true})});
  await ayt.locator(':scope > summary').click();
  await expect(ayt.getByTestId('completed-task')).toHaveCount(1);

  const mathematics = groups.filter({hasText: 'Matematik'});
  await expect(mathematics).toHaveCount(2);
  for (const group of await mathematics.all()) {
    await group.locator(':scope > summary').click();
    await expect(group.getByTestId('completed-task')).toHaveCount(1);
  }
  await expect(page.getByText('Güz matematik görevi', {exact: true})).toBeVisible();
  await expect(page.getByText('Bahar matematik görevi', {exact: true})).toBeVisible();
  const withoutCourse = groups.filter({has: page.getByText('Ders belirtilmemiş', {exact: true})});
  await withoutCourse.locator(':scope > summary').click();
  await expect(withoutCourse.getByText('Derssiz tamamlanan görev', {exact: true})).toBeVisible();


});

test('undoing a recent high-priority task returns it to today and resets its completed steps', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [{...task('undo-task', 'Eski biyoloji görevi', monday, 1), exam: 'TYT', subject: 'Biyoloji', priority: 'high',
    steps: [{id: 'first-step', title: 'İlk testi çöz', completed: true}, {id: 'second-step', title: 'Yanlışları incele', completed: true}]}];
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.update') {
      state.tasks = state.tasks.map(item => item.id === command.payload.id
        ? {...item, ...command.payload, revision: item.revision + 1} : item);
    }
    return route.fulfill({json: commandReceipt(command, state)});
  });
  await openTasks(page, state);
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();
  await page.getByTestId('completed-course').locator(':scope > summary').click();
  await page.getByTestId('completed-task').locator(':scope > summary').click();
  await page.getByRole('button', {name: 'Tamamlamayı geri al'}).click();
  await expect(page.getByTestId('completed-course')).toHaveCount(0);
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toMatchObject({type: 'task.update', payload: {id: 'undo-task', expected_revision: 1,
    progress: 0, steps: [{id: 'first-step', completed: false}, {id: 'second-step', completed: false}]}});

  await page.getByRole('tab', {name: 'Bugün'}).click();
  await expect(page.locator('.task-item h3')).toHaveText(['Eski biyoloji görevi']);
  await expect(page.getByRole('checkbox', {name: 'İlk testi çöz'})).not.toBeChecked();
  await expect(page.getByRole('checkbox', {name: 'Yanlışları incele'})).not.toBeChecked();
  await expect(page.getByRole('button', {name: 'Eski biyoloji görevi düzenle'})).toBeEnabled();
  await expect(page.getByRole('button', {name: 'Çalışmaya başla'})).toBeEnabled();
  expect(commands[0].payload).not.toHaveProperty('plan_date');
});

test('task tabs support arrow wrapping, Home, End and accessible panel links', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  await openTasks(page, {...emptyState(true), authenticated: true});
  const tabs = page.getByRole('tablist', {name: 'Görev görünümü'});
  const day = tabs.getByRole('tab', {name: 'Bugün'});
  const completed = tabs.getByRole('tab', {name: 'Tamamlananlar'});
  await expect(day).toHaveAttribute('aria-selected', 'true');
  await day.focus();
  await day.press('ArrowRight');
  await expect(completed).toBeFocused();
  await completed.press('ArrowRight');
  await expect(day).toBeFocused();
  await day.press('ArrowLeft');
  await expect(completed).toBeFocused();
  await completed.press('Home');
  await expect(day).toBeFocused();
  await day.press('End');
  await expect(completed).toBeFocused();
  await expect(completed).toHaveAttribute('aria-selected', 'true');
  await expect(completed).toHaveAttribute('tabindex', '0');
  await expect(day).toHaveAttribute('tabindex', '-1');
  for (const tab of [day, completed]) {
    const panel = page.locator('#' + await tab.getAttribute('aria-controls'));
    await expect(panel).toHaveAttribute('role', 'tabpanel');
    await expect(panel).toHaveAttribute('aria-labelledby', await tab.getAttribute('id') ?? '');
  }
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
});

test('task tabs and expanded completed details fit a narrow mobile viewport', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.clock.setFixedTime(new Date('2026-09-29T09:00:00.000Z'));
  const state = {...emptyState(true), authenticated: true};
  const longTitle = 'UzunBirBiyolojiGörevBaşlığı'.repeat(7);
  state.tasks = [task('today-mobile', longTitle, tuesday, 0),
    {...task('completed-mobile', longTitle + 'Tamamlandı', monday, 1), exam: 'TYT', subject: 'UzunDersAdı'.repeat(9),
      resource: 'KaynakSayfası'.repeat(25), notes: 'UzunNot'.repeat(80),
      steps: [{id: 'mobile-step', title: 'UzunAltAdımBaşlığı'.repeat(10), completed: true}]}];
  await openTasks(page, state);
  const expectNoHorizontalOverflow = async () => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  };
  await expectNoHorizontalOverflow();
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();
  await expectNoHorizontalOverflow();
  await page.getByTestId('completed-course').locator(':scope > summary').click();
  await expectNoHorizontalOverflow();
  await page.getByTestId('completed-task').locator(':scope > summary').click();
  await expect(page.getByRole('button', {name: 'Tamamlamayı geri al'})).toBeVisible();
  await expectNoHorizontalOverflow();
});

async function openExpiredCompletedTask(page: Page) {
  await page.clock.setFixedTime(new Date(stamp));
  const state = {...emptyState(true), authenticated: true};
  state.tasks = [
    task('today', 'Bugünün görevi', monday, 0, 5),
    {...task('expired', 'Eski tekrar', sunday, 1), revision: 7, steps: [
      {id: 'read', title: 'Notları oku', completed: true},
      {id: 'solve', title: 'Testi çöz', completed: true},
    ]},
  ];
  const commands: TaskCommand[] = [];
  await page.route('**/api/command', route => {
    const command: TaskCommand = route.request().postDataJSON();
    commands.push(command);
    if (command.type === 'task.update') {
      state.tasks = state.tasks.map(item => {
        if (item.id !== command.payload.id) return item;
        const updated = {...item, ...command.payload, revision: item.revision + 1};
        if (updated.steps.length) updated.progress = updated.steps.filter(s => s.completed).length / updated.steps.length;
        return updated;
      });
    }
    return route.fulfill({json: commandReceipt(command, state)});
  });
  await openTasks(page, state);
  return commands;
}

test('undoing an expired archive task requires confirmation and moves it to the end of today in one update', async ({page}) => {
  const commands = await openExpiredCompletedTask(page);
  await page.getByRole('tab', {name: 'Tamamlananlar'}).click();
  await page.getByTestId('completed-course').locator(':scope > summary').click();
  await page.getByTestId('completed-task').locator(':scope > summary').click();
  const undo = page.getByRole('button', {name: 'Tamamlamayı geri al'});
  const dialog = page.getByRole('dialog', {name: 'Görevi yeniden aç'});
  await undo.click();
  await dialog.getByRole('button', {name: 'Vazgeç'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('checkbox', {name: 'Testi çöz'})).toBeChecked();
  expect(commands).toHaveLength(0);
  await undo.click();
  await dialog.getByRole('button', {name: 'Bugüne taşı ve yeniden aç'}).click();
  await expect.poll(() => commands).toMatchObject([{type: 'task.update', payload: {
    id: 'expired', expected_revision: 7, plan_date: monday, position: 6, progress: 0,
    steps: [{id: 'read', completed: false}, {id: 'solve', completed: false}],
  }}]);
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(monday);
  await expect(page.locator('.task-item h3')).toHaveText(['Bugünün görevi', 'Eski tekrar']);
  await expect(page.getByRole('checkbox', {name: 'Notları oku'})).not.toBeChecked();
  expect(commands).toHaveLength(1);
});

test('reopening one step from a past plan preserves the other completed steps', async ({page}) => {
  const commands = await openExpiredCompletedTask(page);
  await page.getByLabel('Plan tarihi').fill(sunday);
  const step = page.getByRole('checkbox', {name: 'Testi çöz'});
  await step.click();
  const dialog = page.getByRole('dialog', {name: 'Görevi yeniden aç'});
  await expect(dialog).toBeVisible();
  expect(commands).toHaveLength(0);
  await dialog.getByRole('button', {name: 'Bugüne taşı ve yeniden aç'}).click();
  await expect.poll(() => commands).toMatchObject([{type: 'task.update', payload: {
    id: 'expired', expected_revision: 7, plan_date: monday, position: 6,
    steps: [{id: 'read', completed: true}, {id: 'solve', completed: false}],
  }}]);
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(monday);
  await expect(page.getByRole('checkbox', {name: 'Notları oku'})).toBeChecked();
  await expect(step).not.toBeChecked();
  await expect(page.locator('[data-task-id="expired"]')).toContainText('%50 tamamlandı');
  expect(commands).toHaveLength(1);
});

test('adding an unfinished step to an expired completed task defaults the reopened plan to today', async ({page}) => {
  const commands = await openExpiredCompletedTask(page);
  await page.getByLabel('Plan tarihi').fill(sunday);
  await page.getByRole('button', {name: 'Eski tekrar düzenle'}).click();
  const edit = page.getByRole('dialog', {name: 'Görevi düzenle'});
  await edit.getByRole('button', {name: 'Alt adım ekle'}).click();
  await edit.getByLabel('3. alt adım').fill('Yanlışları incele');
  await expect(edit.getByLabel('Görev günü')).toHaveValue(monday);
  expect(commands).toHaveLength(0);
  await edit.getByRole('button', {name: 'Görevi kaydet'}).click();
  await expect.poll(() => commands).toMatchObject([{type: 'task.update', payload: {
    id: 'expired', expected_revision: 7, plan_date: monday, position: 6,
    steps: [{id: 'read', completed: true}, {id: 'solve', completed: true}, {title: 'Yanlışları incele', completed: false}],
  }}]);
  await expect(edit).toBeHidden();
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(monday);
  await expect(page.getByRole('checkbox', {name: 'Yanlışları incele'})).not.toBeChecked();
  expect(commands).toHaveLength(1);
});
