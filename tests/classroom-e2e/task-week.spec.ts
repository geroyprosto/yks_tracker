import {randomUUID} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {DEMO_STUDENT_IDS} from '../../src/lib/classroom/demo-seed';
import type {AppState} from '../../src/lib/domain/types';
import {localDate} from '../../src/lib/ui';
import {addCalendarDays} from '../../src/lib/yks-countdown';

test('new task details, step progress and rescheduled date persist through the real demo RPC and reload', async ({page, context, baseURL}) => {
  await expect(await context.request.post('/api/demo', {
    headers: {Origin: new URL(baseURL!).origin}, data: {account_id: DEMO_STUDENT_IDS[24]},
  })).toBeOK();
  const name = 'Işık tekrar ' + randomUUID().slice(0, 8);
  const saved = async () => {
    const response = await context.request.get('/api/state');
    await expect(response).toBeOK();
    const state: AppState = await response.json();
    return state.tasks.filter(t => t.title === name);
  };
  await page.goto('/');
  await page.getByRole('navigation', {name:'Ana gezinme'}).getByRole('button', {name:'Görevlerim'}).click();
  await page.getByRole('button', {name:'Görev ekle', exact:true}).click();
  const form = page.getByRole('dialog', {name:'Yeni görev'});
  await form.getByLabel('Görev başlığı').fill(name);
  await form.getByRole('button', {name:'Alt adımlar, zorluk ve notlar'}).click();
  await form.getByLabel('Zorluk').selectOption('hard');
  await form.getByLabel('Notlar').fill('Çözümü karşılaştır');
  for (const [i, step] of ['Tekrar', 'Uygulama'].entries()) {
    await form.getByRole('button', {name:'Alt adım ekle'}).click();
    await form.getByLabel((i+1) + '. alt adım').fill(step);
  }
  await form.getByRole('button', {name:'Ayrıntıları gizle'}).click();
  await form.getByRole('button', {name:'Görevi kaydet'}).click();
  await expect.poll(saved).toMatchObject([{difficulty:'hard', notes:'Çözümü karşılaştır', progress:0, revision:1}]);
  const [first] = await saved();
  const row = page.locator('[data-task-id="' + first.id + '"]');
  await row.getByRole('checkbox', {name:'Tekrar'}).check();
  await expect.poll(saved).toMatchObject([{id:first.id, progress:0.5, revision:2}]);
  await row.getByRole('button', {name:name + ' düzenle'}).click();
  const edit = page.getByRole('dialog', {name:'Görevi düzenle'});
  await edit.getByRole('button', {name:'Yarın'}).click();
  await edit.getByRole('button', {name:'Görevi kaydet'}).click();
  const tomorrow = addCalendarDays(localDate(), 1)!;
  await expect(edit).toBeHidden();
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(tomorrow);
  await expect.poll(saved).toMatchObject([{id:first.id, plan_date:tomorrow, progress:0.5, difficulty:'hard',
    revision:3, notes:'Çözümü karşılaştır', steps:[{title:'Tekrar', completed:true}, {title:'Uygulama', completed:false}]}]);
  await page.reload();
  await page.getByRole('button', {name:'Çalışma alanında ara'}).click();
  const input = page.getByRole('combobox', {name:'Arama'});
  await input.fill(name);
  await input.press('Enter');
  await expect(row).toBeFocused();
  await expect(row.getByRole('checkbox', {name:'Tekrar'})).toBeChecked();
  await expect(page.getByLabel('Plan tarihi')).toHaveValue(tomorrow);
});

test('review planning links the exact YKS topic and course and leaves mastery unchanged', async ({page, context, baseURL}) => {
  await expect(await context.request.post('/api/demo', {
    headers:{Origin:new URL(baseURL!).origin}, data:{account_id:DEMO_STUDENT_IDS[23]},
  })).toBeOK();
  const read = async ():Promise<AppState> => {
    const response=await context.request.get('/api/state');
    await expect(response).toBeOK();
    return response.json();
  };
  const initial=await read();
  const topic=initial.topics.find(t=>t.exam==='TYT' && t.subject==='Matematik' && !t.review_requested)!;
  const course=initial.education!.courses.find(c=>c.exam===topic.exam && c.catalog_subject===topic.subject && !c.archived)!;
  expect(course).toBeDefined();
  await page.goto('/');
  await page.getByRole('button',{name:'Çalışma alanında ara'}).click();
  await page.getByRole('combobox',{name:'Arama'}).fill([topic.exam, topic.subject, topic.name].join(' '));
  await page.getByRole('option').filter({hasText:topic.name + 'Konu · TYT'}).first().click();
  await page.getByRole('button',{name:topic.name+' tekrar listesine ekle',exact:true}).click();
  await page.getByRole('button',{name:topic.name+' için tekrar planla',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Tekrar planla'});
  const title='Görev ' + randomUUID().slice(0, 8);
  await dialog.getByLabel('Görev başlığı').fill(title);
  await dialog.getByRole('button',{name:'Yarın'}).click();
  await dialog.getByRole('button',{name:'Görevi kaydet'}).click();
  await expect(dialog).toBeHidden();
  const result=await read();
  expect(result.topics.find(t=>t.id===topic.id)).toMatchObject({mastery:topic.mastery,review_requested:true});
  expect(result.tasks.filter(t=>t.title===title)).toMatchObject([{study_type:'Tekrar',course_id:course.id,
    exam:topic.exam,subject:topic.subject,topic_id:topic.id,plan_date:addCalendarDays(localDate(),1)}]);
});
