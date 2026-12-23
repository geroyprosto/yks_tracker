import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAnalysisSnapshot, validAnalysisRange } from '../src/lib/analysis-snapshot';
import { emptyState } from '../src/lib/domain/types';
import { dueAnalysisWindow, reportHistorySummary } from '../src/lib/server/analysis';
import { getAnalysisProviderConfig, providerPayload, reservedCostUsd, type AnalysisProviderConfig } from '../src/lib/server/analysis-provider';

test('eski günlükler kaynak gün, kayıt veya analiz verisi sayılmaz',()=>{
  const state={...emptyState(),server_now:'2026-09-25T10:00:00Z'};
  const before=buildAnalysisSnapshot(state,'2026-09-23','2026-09-24');
  Object.assign(state,{settings:{journal_analysis_enabled:true},journal_entries:[{
    journal_date:'2026-09-23',original_text:'ÖZEL METİN',structured_fields:{mood:'iyi'},ai_shared_fields:['original_text']}]});
  const after=buildAnalysisSnapshot(state,'2026-09-23','2026-09-24');
  assert.deepEqual(after,before);
  assert.equal(after.snapshot.summary.data_days,0);
  assert.doesNotMatch(providerPayload(after.snapshot),/journal|diary|ÖZEL METİN/);
});
test('eski raporlar çalışma verisini korur ve günlük kartlarını dışarıda bırakır',()=>{
  const archived={journal_note:'private',diary_insights:['private'],diary_observations:['private']};
  const safe=reportHistorySummary({schema_version:4,coaching:{...archived,metrics:{...archived,study:{total_seconds:90}},exam_note:'TYT'},
    structured_report:{schema_version:4,...archived},report_metrics:{journal:'private'}});
  assert.doesNotMatch(JSON.stringify(safe),/journal|diary|private/);
  assert.equal(safe?.coaching?.exam_note,'TYT');
  assert.deepEqual(safe?.coaching?.metrics,{study:{total_seconds:90}});
  const legacy=reportHistorySummary({schema_version:3,structured_report:{schema_version:3,journal:'private',wins:{text:'Test'}}});
  assert.deepEqual(legacy?.structured_report,{schema_version:3,wins:{text:'Test'}});
});
test('AI aralığı geçersiz takvim gününü, geleceği ve bir yılı aşmayı reddeder',()=>{
  assert.equal(validAnalysisRange('2026-02-30','2026-03-01','2026-09-25'),false);
  assert.equal(validAnalysisRange('2026-09-25','2026-09-26','2026-09-25'),false);
  assert.equal(validAnalysisRange('2025-01-01','2026-09-25','2026-09-25'),false);
  assert.equal(validAnalysisRange('2026-09-01','2026-09-25','2026-09-25'),true);
});
test('14 günlük zamanlayıcı yalnızca tamamlanan pencereyi seçer',()=>{
  assert.equal(dueAnalysisWindow('2026-09-01','2026-09-14'),null);
  assert.deepEqual(dueAnalysisWindow('2026-09-01','2026-09-15'),{start:'2026-09-01',end:'2026-09-14'});
  assert.deepEqual(dueAnalysisWindow('2026-09-01','2026-09-29'),{start:'2026-09-15',end:'2026-09-28'});
});
test('sunucu API anahtarı ve bütçe ayarları olmadan AI yapılandırılmış görünmez',()=>{
  const old={...process.env};
  try{delete process.env.OPENAI_API_KEY;process.env.OPENAI_MODEL='gpt-6-astra';
    assert.equal(getAnalysisProviderConfig(),null);
  }finally{process.env=old;}
});
test('ücret rezervasyonu giriş ve çıkış için üst sınır kullanır',()=>{
  const config:AnalysisProviderConfig={apiKey:'test',model:'test',inputPrice:10,outputPrice:50,monthlyRequests:10,monthlyUsd:2};
  assert.ok(reservedCostUsd(config,'bir rapor')>=0.11);
});

test('uzun dönem özeti kayıtları sessizce kesmek yerine daha kısa dönem ister',()=>{
  assert.throws(()=>providerPayload({period:{start:'2026-01-01',end:'2026-09-25'},summary:{data_days:200},
    days:Array.from({length:200},(_,index)=>({date:'2026-01-01',seconds:index,subject:'x'.repeat(4000)}))}),/daha kısa bir dönem seç/i);
});

test('çok baytlı konu adları eksiksiz gönderilir',()=>{
  const subject='ğ'.repeat(100);
  const raw=providerPayload({topics:[{subject}]});
  assert.equal(JSON.parse(raw).topics[0].subject,subject);
});
