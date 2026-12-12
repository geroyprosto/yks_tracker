import {z} from 'zod';

export const ranges = [7, 30, 90] as const;
export type UsageRange = typeof ranges[number];
export const featureNames = {
  tasks: 'Görevler', timer: 'Sayaç', topics: 'Konular', practice: 'Soru ve test',
  exams: 'Denemeler', manual: 'Süre girişi', plan: 'Günlük plan', settings: 'Ayarlar',
  journal: 'Günlük', education: 'Öğrenci profili ve dersler', medicine: 'Tıp modülü', other: 'Diğer',
} as const;
const count = z.int().nonnegative();
const day = z.iso.date();
export const usageSchema = z.object({
  asOf:z.iso.datetime({offset:true}), start:day, end:day, previousStart:day, previousEnd:day,
  includeOwner:z.boolean(), students:count, active:count, previous:count, returning:count,
  repeat:count, frequent:count, lastActionDay:day.nullable(), timerSeconds:count, manualSeconds:count,
  days:z.array(z.object({date:day, active:count, actions:count, timerSeconds:count, manualSeconds:count})).min(7).max(90),
  features:z.array(z.object({feature:z.enum(Object.keys(featureNames) as (keyof typeof featureNames)[]),
    students:count, actions:count})),
});
export type UsageReport = z.infer<typeof usageSchema>;
export function usageCSV(report:UsageReport) {
  const rows=report.days.map(d=>[d.date, d.active, d.actions, d.timerSeconds, d.manualSeconds].join(';'));
  return '\uFEFFTarih;Aktif öğrenci;İşlem sayısı;Sayaç (sn);Elle girilen (sn)\r\n'+rows.join('\r\n')+'\r\n';
}
export function studyDuration(seconds:number) {
  const minutes=Math.floor(seconds/60);
  if(seconds>0 && minutes===0)return '<1 dk';
  if(minutes<60)return minutes+' dk';
  return Math.floor(minutes/60)+' sa'+(minutes%60?' '+minutes%60+' dk':'');
}
