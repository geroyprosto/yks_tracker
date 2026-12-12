import {randomUUID} from 'node:crypto';
import {expect, test, type BrowserContext} from '@playwright/test';
import {DEMO_ADMIN_ID,DEMO_STUDENT_IDS,DEMO_TEACHER_IDS} from '../../src/lib/classroom/demo-seed';
import {localDate} from '../../src/lib/ui';
import {usageSchema} from '../../src/lib/classroom/usage';

const headers={Origin:'http://127.0.0.1:3200'};
const api='/api/classroom/usage';
async function login(context:BrowserContext,id:string) {
  await expect(await context.request.post('/api/demo',{headers,data:{account_id:id}})).toBeOK();
}

test('usage API denies non-admin roles, limits ranges and returns no personal details',async({context})=>{
  await login(context,DEMO_TEACHER_IDS[0]);
  expect((await context.request.get(api)).status()).toBe(403);
  await login(context,DEMO_STUDENT_IDS[24]);
  expect((await context.request.get(api)).status()).toBe(403);
  const title='private-'+randomUUID();
  await expect(await context.request.post('/api/command',{headers,data:{type:'task.create',request_id:randomUUID(),
    payload:{title,plan_date:localDate(),planned_minutes:30}}})).toBeOK();
  await login(context,DEMO_ADMIN_ID);
  for(const query of ['days=8','days=30&days=7','owner=true'])expect((await context.request.get(api+'?'+query)).status()).toBe(400);
  const response=await context.request.get(api+'?days=7');
  await expect(response).toBeOK();
  expect(response.headers()['cache-control']).toContain('no-store');
  const data=await response.json();
  const report=usageSchema.parse(data);
  expect(report).toEqual(data);
  expect(report.days).toHaveLength(7);
  expect(report.days.at(-1)!.active).toBeGreaterThanOrEqual(1);
  expect(report.features.some(f=>f.feature==='tasks')).toBe(true);
  expect(report.timerSeconds).toBeGreaterThan(0);
  expect(JSON.stringify(data)).not.toContain(title);
  expect(JSON.stringify(data)).not.toMatch(/@|[a-f0-9]{8}-[a-f0-9]{4}-/);
});

test('admin can switch periods, move through days by keyboard, export the current selection and go back',async({page,context})=>{
  await login(context,DEMO_ADMIN_ID);
  await page.goto('/classroom');
  await page.getByRole('link',{name:'Kullanım',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Kullanım istatistikleri'})).toBeVisible();
  const slider=page.getByRole('slider',{name:'Grafikte gün seç'});
  await expect(slider).toHaveValue('29');
  await page.getByRole('button',{name:'Çalışma süresi',exact:true}).click();
  await expect(page.getByRole('button',{name:'Çalışma süresi',exact:true})).toHaveAttribute('aria-pressed','true');
  await slider.press('Home');
  await expect(slider).toHaveValue('0');
  await expect(page.getByRole('button',{name:'Önceki gün',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Sonraki gün',exact:true}).click();
  await expect(slider).toHaveValue('1');
  await page.getByRole('button',{name:'90 gün',exact:true}).click();
  await expect(slider).toHaveValue('89');
  await expect(page.getByRole('checkbox',{name:/Site sahibinin/})).not.toBeChecked();
  const updated=page.waitForResponse(r=>r.url().endsWith('usage?days=90&owner=1'));
  await page.getByRole('checkbox',{name:/Site sahibinin/}).check();
  expect((await updated).status()).toBe(200);
  const link=page.getByRole('link',{name:'Günlük özeti CSV olarak indir'});
  const csv=decodeURIComponent((await link.getAttribute('href'))!.split(',')[1]);
  expect(csv).toContain('Sayaç (sn);Elle girilen (sn)');
  expect(csv.trim().split('\r\n')).toHaveLength(91);
  expect(csv).not.toMatch(/@|private-|[a-f0-9]{8}-[a-f0-9]{4}-/);
  await page.getByText('Bu sayılar nasıl hesaplanıyor?').click();
  await expect(page.getByText(/Ekran süresi ölçülmez/)).toBeVisible();
  await page.screenshot({path:test.info().outputPath('admin-desktop.png'),fullPage:true});
  await page.setViewportSize({width:320,height:780});
  await page.getByRole('button',{name:'Koyu görünüme geç'}).click();
  await page.getByRole('button',{name:'7 gün',exact:true}).click();
  await expect(slider).toHaveValue('6');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:test.info().outputPath('admin-mobile.png'),fullPage:true});
  await page.getByRole('link',{name:'Hesaplar',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Kullanıcılar'})).toBeVisible();
});

test('a failed summary is retryable and a student cannot see admin navigation via direct links',async({page,context})=>{
  await login(context,DEMO_ADMIN_ID);
  let unavailable=true;
  await page.route(/\/api\/classroom\/usage\?/,route=>unavailable?route.fulfill({status:503,json:{}}):route.continue());
  await page.goto('/classroom?view=usage');
  await expect(page.getByRole('alert').filter({hasText:'Rapor yüklenemedi'})).toBeVisible();
  unavailable=false;
  await page.getByRole('button',{name:'Tekrar dene'}).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await login(context,DEMO_STUDENT_IDS[24]);
  await page.reload();
  await expect(page.getByRole('link',{name:'Öğrenci alanına geç'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Yönetim bölümleri'})).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveCount(0);
});
