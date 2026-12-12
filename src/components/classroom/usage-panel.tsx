'use client';

import Link from 'next/link';
import {useEffect, useState} from 'react';
import {Activity, ArrowDownToLine, ChartNoAxesColumn, ChevronLeft, ChevronRight, Clock3, RefreshCw, Repeat2, Users} from 'lucide-react';
import {featureNames, ranges, studyDuration, usageCSV, usageSchema, type UsageRange, type UsageReport} from '@/lib/classroom/usage';
import {formatDay} from '@/lib/ui';
import styles from './usage-panel.module.css';

const shortDate=(date:string)=>formatDay(date,{day:'numeric',month:'short'});
const fullDate=(date:string)=>formatDay(date,{day:'numeric',month:'short',year:'numeric'});
const num=new Intl.NumberFormat('tr-TR');
const ratio=(part:number,whole:number)=>whole?'%'+Math.round(part/whole*100):'—';

export function AdminNavigation({analytics}:{analytics:boolean}) {
  return <nav className={styles.nav} aria-label="Yönetim bölümleri">
    <Link href="/classroom" aria-current={!analytics?'page':undefined}><Users size={17}/>Hesaplar</Link>
    <Link href="/classroom?view=usage" aria-current={analytics?'page':undefined}><ChartNoAxesColumn size={17}/>Kullanım</Link>
  </nav>;
}

export function UsagePanel() {
  const [days,setDays]=useState<UsageRange>(30);
  const [include,setInclude]=useState(false);
  const [revision,setRevision]=useState(0);
  const refresh=()=>setRevision(n=>n+1);
  return <section aria-label="Öğrenci kullanım özeti" className={styles.area}>
    <div className={styles.toolbar}>
      <div className={styles.switcher} role="group" aria-label="Rapor dönemi">
        {ranges.map(n=><button key={n} type="button" aria-pressed={days===n} onClick={()=>setDays(n)}>{n} gün</button>)}
      </div>
      <label><input type="checkbox" checked={include} onChange={e=>setInclude(e.target.checked)}/>Site sahibinin öğrenci hesabını dahil et</label>
      <button type="button" className={styles.action} onClick={refresh}><RefreshCw size={15}/>Yenile</button>
    </div>
    <UsageRequest key={[days,include,revision].join('/')} days={days} include={include} refresh={refresh}/>
  </section>;
}

function UsageRequest({days,include,refresh}:{days:UsageRange;include:boolean;refresh:()=>void}) {
  const [report,setReport]=useState<UsageReport>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    let stale=false;
    async function load() {
      try {
        const response=await fetch('/api/classroom/usage?days='+days+'&owner='+Number(include),{
          signal:controller.signal,cache:'no-store',
        });
        if(stale)return;
        if(response.status===401||response.status===403){
          setError('Bu rapor için onaylı bir yönetici hesabıyla giriş yapmalısın.');
          return;
        }
        if(!response.ok)throw new Error();
        const data=usageSchema.parse(await response.json());
        if(data.days.length!==days||data.includeOwner!==include)throw new Error();
        if(!stale)setReport(data);
      } catch {
        if(!stale)setError('Rapor yüklenemedi. Bağlantını kontrol edip tekrar dene.');
      } finally {clearTimeout(timeout);}
    }
    void load();
    return ()=>{stale=true;clearTimeout(timeout);controller.abort()};
  },[days,include]);
  if(error)return <div role="alert" className={styles.message}>{error}<button type="button" className={styles.action} onClick={refresh}>Tekrar dene</button></div>;
  if(!report)return <p role="status" className={styles.message}>Kullanım özeti hazırlanıyor…</p>;
  return <Report report={report}/>;
}

function Report({report:r}:{report:UsageReport}) {
  const dateRange=fullDate(r.start)+' – '+fullDate(r.end);
  const prior=fullDate(r.previousStart)+' – '+fullDate(r.previousEnd);
  const today=r.days[r.days.length-1];
  const change=r.active-r.previous;
  const actionCount=r.days.reduce((sum,d)=>sum+d.actions,0);
  const last=r.lastActionDay?fullDate(r.lastActionDay):'Henüz işlem yok';
  const stages:[string,number][]=[
    ['Onaylı öğrenci',r.students],['En az 1 gün',r.active],['En az 2 farklı gün',r.repeat],['En az 7 farklı gün',r.frequent],
  ];
  return <>
    <div className={styles.caption}><strong>{dateRange}</strong><span>Son kayıtlı işlem günü · {last}</span></div>
    <div className={styles.metrics}>
      <div><h3><Users/>Aktif öğrenci</h3><strong>{r.active} <small>/ {r.students}</small></strong>
        <p>{change===0?'Önceki dönemle aynı':Math.abs(change)+' öğrenci '+(change>0?'artış':'azalış')}</p></div>
      <div><h3><Repeat2/>Geri dönüş</h3><strong>{ratio(r.returning,r.previous)}</strong>
        <p>{r.previous?r.previous+' öğrenciden '+r.returning+' kişi döndü':'Önceki dönemde işlem yok'}</p></div>
      <div><h3><Activity/>Bugün aktif</h3><strong>{today.active}</strong><p>{num.format(today.actions)} işlem kaydedildi</p></div>
      <div><h3><Clock3/>Kayıtlı çalışma</h3><strong>{studyDuration(r.timerSeconds+r.manualSeconds)}</strong>
        <p>Sayaç {studyDuration(r.timerSeconds)} · Elle {studyDuration(r.manualSeconds)}</p></div>
    </div>
    {r.active===0&&<p className={styles.empty} role="status">{r.students===0?'Bu kapsamda onaylı öğrenci yok.':'Bu dönemde uygulama üzerinden kaydedilmiş işlem yok.'}
      {r.days.length<90?' Daha uzun bir dönem seçebilirsin.':''}</p>}
    <div className={styles.layout}>
      <DailyChart report={r}/>
      <section className={styles.panel} aria-label="Kullanım sıklığı">
        <h2>Kullanım sıklığı</h2>
        <p>Seçilen dönemde işlem yapılan farklı günler</p>
        <ol className={styles.steps}>{stages.map(([title,value],i)=><li key={title}>
          <div><span>{title}</span><strong>{value}</strong></div>
          <div className={styles.track}><i style={{width:(r.students?value/r.students*100:0)+'%'}}/></div>
          {i>0&&<small>{stages[i-1][1]-value} öğrenci {['','hiç işlem yapmadı','tek günde kaldı','2–6 gün işlem yaptı'][i]}</small>}
        </li>)}</ol>
      </section>
    </div>
    <section className={styles.panel} aria-label="Özellik kullanımı">
      <div className={styles.caption}><h2>En çok kullanılan özellikler</h2><span>{num.format(actionCount)} kayıtlı işlem</span></div>
      {r.features.length?<div className={styles.features}>
        {r.features.map(f=><div key={f.feature}>
          <div><strong>{featureNames[f.feature]}</strong><span>{f.students} öğrenci · {num.format(f.actions)} işlem</span></div>
          <div className={styles.track}><i style={{width:(100*f.students/Math.max(1,r.active))+'%'}}/></div>
        </div>)}
      </div>:<p>Seçilen dönemde özellik kullanımı görülmedi.</p>}
    </section>
    <details className={styles.guide}><summary>Bu sayılar nasıl hesaplanıyor?</summary>
      <p><b>Aktif öğrenci</b> sayısı, seçilen günlerde uygulamada en az bir işlem kaydeden onaylı öğrencileri kapsar. Sadece sayfa görüntüleme, taslakların otomatik kaydı, oturum yenileme ve YKSim eklentisinin yazdığı kayıtlar sayılmaz. Çevrimdışı işlemler eşitlendiği gün görünür.</p>
      <p><b>Geri dönüş</b> oranı, {prior} döneminde aktif öğrencilerin kaçının bu dönemde de işlem yaptığını gösterir. Bugün henüz tamamlanmadı. Gün sınırları İstanbul saatine göredir.</p>
      <p><b>Çalışma süresi</b> bitmiş sayaçların dönem içindeki molasız süresini ve çalışma tarihine göre elle girilen süreleri içerir. Ekran süresi ölçülmez. Geçmiş tarihli bir süre, işlemin kaydedildiği günden farklı bir güne ait olabilir.</p>
      <p>Özellikler kullanan öğrenci sayısına göre sıralanır. Çubuklar aktif öğrencilerin ne kadarının o özelliği kullandığını gösterir. Bir öğrenci birden fazla özellik kullanabilir.</p>
    </details>
  </>;
}

function DailyChart({report:r}:{report:UsageReport}) {
  const [index,select]=useState(r.days.length-1);
  const day=r.days[index];
  const [time,setTime]=useState(false);
  const amount=(d:typeof day)=>time?d.timerSeconds+d.manualSeconds:d.active;
  const peak=Math.max(...r.days.map(amount));
  const selected=fullDate(day.date)+' · '+day.active+' öğrenci · '+num.format(day.actions)+' işlem · '+studyDuration(day.timerSeconds+day.manualSeconds);
  const csv='data:text/csv;charset=utf-8,'+encodeURIComponent(usageCSV(r));
  return <section className={styles.panel} aria-label="Günlük kullanım grafiği">
    <div className={styles.caption}>
      <h2>Günlük kullanım</h2>
      <a className={styles.download} href={csv} download={'yksim-'+r.start+'-'+r.end+(r.includeOwner?'-tum':'')+'.csv'} aria-label="Günlük özeti CSV olarak indir"><ArrowDownToLine size={16}/>CSV</a>
    </div>
    <div className={styles.mode} role="group" aria-label="Grafik ölçüsü">
      <button type="button" onClick={()=>setTime(false)} aria-pressed={!time}>Aktif öğrenci</button>
      <button type="button" onClick={()=>setTime(true)} aria-pressed={time}>Çalışma süresi</button>
      <span>{peak?'En yüksek · '+(time?studyDuration(peak):peak+' öğrenci'):'Bu dönemde veri yok'}</span>
    </div>
    <div className={styles.cursor}>
      <button type="button" onClick={()=>select(index-1)} disabled={index===0} aria-label="Önceki gün"><ChevronLeft size={16}/></button>
      <span role="status">{selected}</span>
      <button type="button" onClick={()=>select(index+1)} disabled={index===r.days.length-1} aria-label="Sonraki gün"><ChevronRight size={16}/></button>
    </div>
    <div className={styles.plot}>
      <div className={styles.chart}>
        {r.days.map((d,i)=><div key={d.date} data-selected={index===i} aria-hidden="true">
          <i style={{height:amount(d)*100/Math.max(1,peak)+'%'}}/>
        </div>)}
        <input type="range" value={index} min="0" max={r.days.length-1} step="1" aria-label="Grafikte gün seç"
          aria-valuetext={selected} onChange={e=>select(Number(e.target.value))}/>
      </div>
    </div>
    <div className={styles.labels} aria-hidden="true">{[r.start,r.days[Math.floor(r.days.length/2)].date,r.end].map(d=><span key={d}>{shortDate(d)}</span>)}</div>
  </section>;
}
