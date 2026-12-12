import type {CoachSignal} from './coach-evidence';
import type {AppState} from './domain/types';
import {MEDICINE_CATALOG_VERSION, medicineMasteryLabels, type MedicineCatalog, type MedicineProgress,
  type MedicineState, type MedicineTopic, type MedicineUnit} from './medicine';

type Stage = Pick<MedicineProgress,'mastery'|'review_requested'>;
type Scope = {year:number; stages:Map<string,Stage>};

/** Select study stages before loading the curriculum. Notes and marks stay out of the coach. */
export function medicineCoachScope(state:AppState, medicine:MedicineState):Scope|null {
  const profile = medicine.profile;
  if (!state.configured || !state.authenticated || state.education?.needs_onboarding ||
    state.education?.profile?.education_level !== 'university' || !profile?.enabled ||
    profile.catalog_version !== MEDICINE_CATALOG_VERSION) return null;
  const {active_year:year,academic_year:academic} = profile;
  if (!Number.isInteger(year) || year < 1 || year > 4 || !/^20\d{2}-20\d{2}$/.test(academic) ||
    Number(academic.slice(5)) !== Number(academic.slice(0,4)) + 1) return null;

  const stages = new Map<string,Stage>();
  for (const {academic_year,topic_id,mastery,review_requested} of medicine.progress) {
    if (academic_year !== academic || !topic_id.startsWith('d'+year+'-') ||
      !Number.isInteger(mastery) || mastery < 0 || mastery > 4 ||
      (!review_requested && (mastery === 0 || mastery === 4))) continue;
    stages.set(topic_id,{mastery,review_requested});
  }
  return stages.size ? {year,stages} : null;
}

function studyAdvice(stage:Stage) {
  if (stage.mastery === 0) return 'İlk alt başlığı oku. Kaynağı kapatıp ana fikri kendi cümlelerinle yaz.';
  if (stage.review_requested) return 'Tekrar için işaretlediğin konuyu kaynağa bakmadan anlat. Hatırlamakta zorlandığın kısmı seç.';
  if (stage.mastery === 1) return 'Kaldığın alt başlığı tamamla. Ana fikri tek cümlede özetle.';
  if (stage.mastery === 2) return 'İlk çalışmandan aklında kalanları yaz. Kendine iki kısa soru hazırlayıp yanıtla.';
  return 'Son tekrarda zorlandığın noktayı seç. Bu kez kaynağa bakmadan açıklamayı dene.';
}

export function coachMedicine(scope:Scope|null, catalog:MedicineCatalog|null):CoachSignal[] {
  if (!scope || catalog?.version !== MEDICINE_CATALOG_VERSION) return [];
  const candidates:{topic:MedicineTopic; unit:MedicineUnit; stage:Stage}[] = [];
  for (const unit of catalog.units) {
    if (unit.year !== scope.year) continue;
    for (const topic of unit.topics) {
      const stage = scope.stages.get(topic.id);
      if (stage) candidates.push({topic,unit,stage});
    }
  }
  // Honor explicit requests first. Equal stages follow the curriculum, not an inferred review date.
  candidates.sort((a,b)=>Number(b.stage.review_requested)-Number(a.stage.review_requested) ||
    a.stage.mastery-b.stage.mastery);
  return candidates.slice(0,2).map(({topic,unit,stage})=>{
    const kind = unit.kind === 'kurul' ? 'Kurul '+unit.id.split('k').at(-1) : unit.kind === 'staj' ? 'Staj' : 'KEG';
    const evidence = ['Dönem '+unit.year, kind, unit.name, topic.subject !== unit.name && topic.subject,
      medicineMasteryLabels[stage.mastery], stage.review_requested && 'Tekrar listende'].filter(Boolean).join(' · ');
    return {key:'medicine:'+topic.id, kind:'topic', label:topic.name, subject:topic.subject.slice(0,120),
      exam:null, evidence, advice:studyAdvice(stage)};
  });
}
