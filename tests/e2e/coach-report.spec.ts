import {expect, test, type Page} from '@playwright/test';
import {emptyState, type AppState} from '../../src/lib/domain/types';
import {defaultModules, emptyEducation} from '../../src/lib/education';
import {formatDay} from '../../src/lib/ui';

const today = '2026-12-12';
const stamp = today + 'T09:00:00.000Z';
const selected = '2026-12-10';
const previous = '2026-12-03';

async function openReport(page: Page, restricted = false) {
  await page.setViewportSize(restricted ? {width:360,height:800} : {width:1366,height:900});
  await page.clock.setFixedTime(new Date(stamp));
  const state: AppState = {
    ...emptyState(true), authenticated:true, server_now:stamp,
    manual_study_entries:[
      {id:'current',study_date:selected,subject:'Fizik',duration_seconds:2700,created_at:stamp},
      {id:'prior',study_date:previous,subject:'Fizik',duration_seconds:1200,created_at:stamp},
    ],
    practice_entries:[{id:'practice',practice_date:selected,subject:'Fizik',exam:'TYT',question_count:37,
      test_count:2,created_at:stamp,updated_at:stamp,revision:1}],
    day_marks:[{id:'rest',mark_date:'2026-12-09',kind:'rest',created_at:stamp,updated_at:stamp,revision:1}],
  };
  if (restricted) state.education = {...emptyEducation(), can_commit:true, profile:{
    education_level:'university',yks_goal:false,grade:null,department:'İktisat',university_year:'1',
    yks_track:'undecided',active_term_id:null,revision:1,onboarding_completed_at:stamp,
    modules:{...defaultModules,statistics:false,tasks:false,results:false},
  }};
  const writes: string[] = [];
  await page.route('**/api/state', route=>route.fulfill({json:state}));
  await page.route('**/api/classroom/session', route=>route.fulfill({json:{account:null}}));
  await page.route('**/api/calendar/today', route=>route.fulfill({json:{
    connected:false,date:today,timezone:'Europe/Istanbul',events:[],refreshedAt:stamp,
  }}));
  await page.route('**/api/analysis', route=>route.fulfill({json:{reports:[]}}));
  await page.route('**/api/command', route=>{
    writes.push(route.request().postDataJSON().type);
    return route.abort();
  });
  await page.goto('/');
  if (restricted) await page.getByRole('button',{name:'Menüyü aç',exact:true}).click();
  await page.getByRole('navigation',{name:'Ana gezinme'}).getByRole('button',{name:'Koçum',exact:true}).click();
  await page.getByRole('button',{name:'Haftalık özet',exact:true}).click();
  const report = page.getByRole('region',{name:'Haftalık çalışma özeti'});
  await expect(report).toBeVisible();
  return {report,writes};
}

test('haftalık özette iki dönem karşılaştırılır ve seçilen günün çalışma ayrıntıları açılır', async ({page})=>{
  const {report,writes} = await openReport(page);
  const toggle = report.getByRole('group',{name:'Haftalık grafik ölçüsü'});
  const duration = toggle.getByRole('button',{name:'Süre'});
  const questions = toggle.getByRole('button',{name:'Soru'});
  const days = report.getByRole('list',{name:'Günlük çalışma süreleri'});
  await expect(duration).toHaveAttribute('aria-pressed','true');
  await expect(days.getByRole('button')).toHaveCount(7);
  await expect(days.getByRole('button',{name:/Dinlenme/})).toHaveCount(1);
  await expect(days.getByRole('button',{name:/Bugün devam ediyor/})).toHaveCount(1);
  await questions.press('Enter');
  await expect(questions).toHaveAttribute('aria-pressed','true');
  await expect(duration).toHaveAttribute('aria-pressed','false');
  await expect(report.getByText('37 soru',{exact:true})).toBeVisible();
  const practice = report.getByRole('list',{name:'Günlük soru sayıları'});
  await expect(practice.getByRole('button',{name:formatDay(selected)+', 37 soru'}))
    .toHaveAccessibleName(new RegExp('Önceki dönem '+formatDay(previous)+', kayıt yok'));
  await duration.click();
  const day = days.getByRole('button',{name:formatDay(selected)+', 45 dk'});
  await expect(day).toHaveAccessibleName(new RegExp('Önceki dönem '+formatDay(previous)+', 20 dk'));
  await day.press('Enter');
  await expect(page.getByRole('heading',{name:'Çalışma İstatistikleri',exact:true})).toBeVisible();
  const detail = page.locator('.study-day-detail');
  await expect(detail.getByRole('heading',{name:formatDay(selected),exact:true})).toBeVisible();
  await expect(detail.locator('.study-day-heading strong')).toHaveText('45 dk');
  expect(writes).toEqual([]);
});

test('mobil haftalık özet kapalı modüllere geçiş veya veri sunmaz', async ({page})=>{
  const {report,writes} = await openReport(page,true);
  const days = report.getByRole('list',{name:'Günlük çalışma süreleri'});
  await expect(days.getByRole('img')).toHaveCount(7);
  await expect(days.getByRole('img',{name:formatDay(selected)+', 45 dk'})).toBeVisible();
  await expect(days.getByRole('button')).toHaveCount(0);
  await expect(report.getByRole('group',{name:'Haftalık grafik ölçüsü'})).toHaveCount(0);
  const table = report.getByRole('table',{name:'Yedi günlük dönemlerin karşılaştırması'});
  await expect(table.getByRole('rowheader',{name:'Dinlenme günü'})).toBeVisible();
  await expect(table.getByRole('rowheader',{name:/Soru|Test|sınavı kaydı|Deneme kaydı|Tamamlanmış görev/})).toHaveCount(0);
  await report.locator('summary').click();
  await expect(report.getByText(/elle girilen süre 45 dk/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(writes).toEqual([]);
});
