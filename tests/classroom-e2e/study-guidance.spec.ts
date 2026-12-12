import {randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {DEMO_STUDENT_IDS} from '../../src/lib/classroom/demo-seed';
import type {AppState} from '../../src/lib/domain/types';
import {localDate} from '../../src/lib/ui';

test('a real exam note persists without changing scores and the recommended timer keeps the task open',async({page,context,baseURL})=>{
  const headers={Origin:new URL(baseURL!).origin};
  await expect(await context.request.post('/api/demo',{headers,data:{account_id:DEMO_STUDENT_IDS[28]}})).toBeOK();
  const read=async():Promise<AppState>=>{
    const response=await context.request.get('/api/state');
    await expect(response).toBeOK();
    return response.json();
  };
  const name='Adım kontrolü '+randomUUID().slice(0,8);
  await expect(await context.request.post('/api/command',{headers,data:{type:'task.create',request_id:randomUUID(),
    payload:{title:name,plan_date:localDate(),planned_minutes:15,priority:'high'}}})).toBeOK();
  const before=await read();
  const task=before.tasks.find(t=>t.title===name)!;
  const exam=before.exams.find(e=>e.format_code==='TYT')!;
  const note='Kısa tekrar '+randomUUID().slice(0,8);
  await page.goto('/');
  const nav=page.getByRole('navigation',{name:'Ana gezinme'});
  await nav.getByRole('button',{name:'Sınav Sonuçları'}).click();
  await page.getByRole('tab',{name:'Yanlış ve boşlar'}).click();
  const panel=page.getByRole('tabpanel',{name:'Yanlış ve boşlar'});
  await panel.getByLabel('İncelenen deneme').selectOption(exam.id);
  await panel.getByRole('button',{name:'Notu düzenle'}).click();
  await page.getByLabel('Tekrar notların').fill(note);
  await page.getByRole('button',{name:'Notu kaydet'}).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const saved=(await read()).exams.find(e=>e.id===exam.id)!;
  expect(saved.notes).toBe(note);
  expect(saved.total_net).toBe(exam.total_net);
  expect(saved.results).toEqual(exam.results);
  await page.reload();
  const next=page.locator('.tasks-summary-card details').filter({hasText:'Sıradaki öneri'});
  await next.locator('summary').click();
  await next.getByRole('button',{name:'15 dk',exact:true}).click();
  await expect(next).toContainText(name);
  await next.getByRole('button',{name:/15 dakikalık sayacı başlat/}).click();
  await expect.poll(async()=>(await read()).sessions.filter(s=>s.task_id===task.id)).toMatchObject([
    {status:'running',target_seconds:900,mode:'countdown'}
  ]);
  expect((await read()).tasks.find(t=>t.id===task.id)).toMatchObject({revision:task.revision,progress:0});
});
