import {randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {DEMO_STUDENT_IDS} from '../../src/lib/classroom/demo-seed';
import type {AppState} from '../../src/lib/domain/types';
import {localDate} from '../../src/lib/ui';

test('coach turns real exam evidence into one editable task, then starts its own countdown',async({page,context,baseURL})=>{
  const headers={Origin:new URL(baseURL!).origin};
  await expect(await context.request.post('/api/demo',{headers,data:{account_id:DEMO_STUDENT_IDS[31]}})).toBeOK();
  const read=async():Promise<AppState>=>{
    const response=await context.request.get('/api/state');
    await expect(response).toBeOK();
    return response.json();
  };
  const before=await read();
  const name='Koç çalışması '+randomUUID().slice(0,8);
  await page.goto('/?page=coach');
  const panel=page.getByRole('region',{name:'Sıradaki çalışma'});
  await page.getByLabel('Ayırabileceğim dakika').fill('23');
  await page.getByLabel('Plan tercihleri',{exact:true}).click();
  await page.getByLabel('Önceliğin').selectOption('exam');
  await page.getByRole('button',{name:'Planı güncelle'}).click();
  await expect(panel).toContainText('Yanlış analizi');
  await panel.getByRole('button',{name:'Göreve dönüştür'}).click();
  const dialog=page.getByRole('dialog',{name:'Öneriyi göreve dönüştür'});
  await expect(dialog.getByLabel('Görev günü')).toHaveValue(localDate());
  await expect(dialog.getByLabel('Planlanan net dakika')).toHaveValue('23');
  await expect(dialog.getByLabel('1. alt adım')).not.toHaveValue('');
  await dialog.getByLabel('Görev başlığı').fill(name);
  await dialog.getByLabel('Öncelik').selectOption('high');
  expect((await read()).tasks).toHaveLength(before.tasks.length);
  await dialog.getByRole('button',{name:'Görevi kaydet'}).click();
  await expect(dialog).toBeHidden();
  const after=await read();
  expect(after.tasks).toHaveLength(before.tasks.length+1);
  const task=after.tasks.find(t=>t.title===name)!;
  expect(task).toMatchObject({priority:'high',planned_minutes:23,study_type:'Yanlış analizi',progress:0});
  expect(task.steps).toHaveLength(2);
  expect(after.exams).toEqual(before.exams);
  await page.reload();
  await page.getByLabel('Ayırabileceğim dakika').fill('12');
  await page.getByLabel('Plan tercihleri',{exact:true}).click();
  await page.getByLabel('Önceliğin').selectOption('finish');
  await page.getByRole('button',{name:'Planı güncelle'}).click();
  await expect(panel).toContainText(name);
  await panel.getByRole('button',{name:'12 dk başla'}).click();
  await expect.poll(async()=>(await read()).sessions.filter(s=>s.task_id===task.id)).toMatchObject([
    {status:'running',target_seconds:720,mode:'countdown',course_id:task.course_id}
  ]);
  expect((await read()).tasks.find(t=>t.id===task.id)).toMatchObject({revision:task.revision,progress:0});
});
