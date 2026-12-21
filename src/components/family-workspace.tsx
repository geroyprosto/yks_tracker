'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import {QRCodeSVG} from 'qrcode.react';
import {Check,Download,RefreshCw,Share2,Smartphone,Unlink} from 'lucide-react';
import {amount,dateLabel,dayLabel,duration,reportFile,timeLabel,type FamilyData,type Slot,type Summary} from '@/lib/family-report';
import {Modal} from './modal';
import s from './family-workspace.module.css';

const devices={mother:'Annem',father:'Babam'};
type Command={op:'open'}|{op:'issue'|'revoke';slot:Slot}|{op:'paid';paid:number};
type Dialog={kind:'issue';slot:Slot;code:string}|{kind:'revoke';slot:Slot}|{kind:'paid'}|{kind:'share';summary:Summary;weekly:boolean};

export function FamilyWorkspace(){
  const [data,setData]=useState<FamilyData>();
  const [dialog,setDialog]=useState<Dialog>();
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const gate=useRef(false);
  const call=useCallback(async(input:Command,silent=false)=>{
    if(gate.current)return;
    gate.current=true;
    if(!silent){setBusy(true);setNotice('')}
    try{
      const response=await fetch('/api/family',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(input),cache:'no-store',signal:AbortSignal.timeout(13000)});
      const result=await response.json();
      if(!response.ok||!result.ok){
        setError(result.error?.message??(response.status===409?'Cihaz durumu değişti. Yenileyip tekrar dene.':'Bağlantı kurulamadı.'));
        return;
      }
      const {code,...summary}=result;
      setData(summary);
      setError('');
      if(input.op==='issue')setDialog({kind:'issue',slot:input.slot,code});
      else if(input.op!=='open'){
        setDialog(undefined);
        setNotice(input.op==='paid'?'Ödenen tutar güncellendi.':'Bağlantı kaldırıldı.');
      }
    }catch{setError('Veriler yenilenemedi. Bağlantını kontrol edip tekrar dene.')}
    finally{gate.current=false;setBusy(false)}
  },[]);
  const pairing=dialog?.kind==='issue'?dialog.slot:null;
  useEffect(()=>{
    const sync=()=>{if(document.visibilityState==='visible')void call({op:'open'},true)};
    queueMicrotask(sync);
    const timer=setInterval(sync,pairing?3500:60000);
    window.addEventListener('focus',sync);
    document.addEventListener('visibilitychange',sync);
    return()=>{clearInterval(timer);window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',sync)};
  },[call,pairing]);
  const refresh=<button className={s.action} disabled={busy} onClick={()=>void call({op:'open'})}><RefreshCw size={16}/> Yenile</button>;
  if(!data)return <div role="status">{error||'Aile özeti yükleniyor…'} {error&&refresh}</div>;
  const {live,devices:links,report}=data,day=live.days[live.days.length-1];
  const close=()=>setDialog(undefined);
  const share=(summary:Summary,weekly:boolean)=>setDialog({kind:'share',summary,weekly});
  const warning=error&&<p role="alert" className={s.warning}>{error}</p>;
  return <section className={s.workspace} aria-label="Aile özetim">
    {notice&&<p role="status">{notice}</p>}{!dialog&&warning}
    <div className={s.grid}>
      <div className={s.stack}>
        <div className={s.hero}>
          <div className={s.head}><div><b>Bu hafta</b><strong>{amount(live.week.amount)}</strong></div>
            <Image src="/aile/kumbara.png" width="112" height="112" alt="" unoptimized/></div>
          <div className={s.facts}>
            <span>Bugün<b>{amount(day.amount)}</b></span><span>Soru<b>{day.questions.toLocaleString('tr-TR')}</b></span>
            <span>Çalışma<b>{duration(day.seconds)}</b></span>
          </div>
        </div>
        <div className={s.surface}>
          <div className={s.line}><h2>Haftalık özet</h2>{refresh}</div>
          <div className={s.period}>{live.monday===day.date?dateLabel(day.date):dateLabel(live.monday)+' – '+dateLabel(day.date)} · {timeLabel(live.asOf)}</div>
          <table className={s.table}><thead><tr><th>Gün</th><th>Soru</th><th>Süre</th><th>Kazanç</th></tr></thead>
            <tbody>{live.days.map(d=><tr key={d.date}><td>{dayLabel(d.date)}</td>
              {d.recorded?<><td>{d.questions.toLocaleString('tr-TR')}</td><td>{duration(d.seconds)}</td><td>{amount(d.amount)}</td></>:<td colSpan={3}>Kayıt yok</td>}</tr>)}</tbody>
            <tfoot><tr><th>Toplam</th><td>{live.week.questions.toLocaleString('tr-TR')}</td><td>{duration(live.week.seconds)}</td><td>{amount(live.week.amount)}</td></tr></tfoot>
          </table>
          <div className={s.line}><p className={s.sub}>1 TL / soru · 10 TL / saat</p>
            <button className="button primary" onClick={()=>share(live,live.days.length===7)}><Share2 size={17}/> Raporu paylaş</button></div>
          {report?<button className={s.evening} onClick={()=>share(report,report.days.length===7)}>{dateLabel(report.date)} · 22.00 raporu <Share2 size={15}/></button>
            :<p className={s.sub}>Akşam raporu 22.00’de, haftalık rapor pazar günü hazır olur.</p>}
        </div>
      </div>
      <div className={s.stack}>
        <div className={s.surface}>
          <h2>Aile telefonları</h2><p className={s.sub}>Yalnızca soru, süre ve tutarlar paylaşılır.</p>
          {(Object.keys(devices) as Slot[]).map(slot=>{
            const d=links[slot];
            return <div key={slot} className={s.device}>
              <Smartphone size={23}/><div><b>{devices[slot]}</b>
                <small>{d?.connected?'Bağlı'+(d.seen?' · '+timeLabel(d.seen):''):d?.expires?'Kod bekleniyor':'Bağlı değil'}</small></div>
              {d?.connected?<button className={s.action} onClick={()=>setDialog({kind:'revoke',slot})} disabled={busy}><Unlink size={15}/> Kaldır</button>
                :<button className={s.action} onClick={()=>void call({op:'issue',slot})} disabled={busy}>{d?'Yeni kod':'Bağla'}</button>}
            </div>
          })}
          <a className={s.apk} href="/aile/YKSIM-Aile.apk" download><Download size={17}/> Android uygulamasını indir</a>
          <p className={s.sub}>APK’yı telefona kur. Burada Bağla’ya basıp kodu uygulamada okut. Ardından ana ekrana widget’ı ekle.</p>
        </div>
        <div className={s.surface}>
          <h2>{live.balance<0?'Fazla ödeme':'Ödenecek tutar'}</h2><strong className={s.balance}>{amount(Math.abs(live.balance))}</strong>
          <p className={s.sub}>{dateLabel(data.start)} itibarıyla biriken kazançtan ödemeler düşülür.</p>
          <div className={s.line}><span>Ödenen <b>{amount(data.paid)}</b></span>
            <button className={s.action} onClick={()=>setDialog({kind:'paid'})}>Düzenle</button></div>
        </div>
      </div>
    </div>
    {dialog?.kind==='issue'&&<Modal title={devices[dialog.slot]} onClose={close}>
      <div className={s.dialog}>
        {links[dialog.slot]?.connected?<><Check size={38}/><b>Telefon bağlandı.</b><button className="button primary" onClick={close}>Tamam</button></>:
          links[dialog.slot]?.expires?<><p>YKSİM Aile’de “QR kodu okut”a dokun.</p>
            <QRCodeSVG value={'YKSIM-AILE:'+dialog.code} size={212} marginSize={4} level="M" title="Tek kullanımlık bağlantı kodu"/>
            <code>{dialog.code.match(/.{4}/g)?.join(' ')}</code>
            <p>Kodu elle de girebilirsin. Son saat {timeLabel(links[dialog.slot]!.expires!)}.</p>
            <button className={s.action} disabled={busy} onClick={()=>void call({op:'revoke',slot:dialog.slot})}>Kodu iptal et</button></>
            :<><p>Kodun süresi doldu.</p><button className="button primary" disabled={busy} onClick={()=>void call({op:'issue',slot:dialog.slot})}>Yeni kod al</button></>}
        {warning}
      </div></Modal>}
    {dialog?.kind==='revoke'&&<Modal title="Bağlantıyı kaldır" onClose={close}>
      <p>“{devices[dialog.slot]}” artık yeni veri alamayacak. Telefon çevrimiçi olduğunda kartı temizlenecek.</p>
      <div className={s.line}><button className={s.action} onClick={close}>Vazgeç</button><button className="button primary" disabled={busy} onClick={()=>void call({op:'revoke',slot:dialog.slot})}>Bağlantıyı kaldır</button></div>{warning}</Modal>}
    {dialog?.kind==='paid'&&<Modal title="Ödenen toplam" onClose={close}>
      <form onSubmit={e=>{e.preventDefault();const paid=String(new FormData(e.currentTarget).get('paid')).replace(',','.');
        void call({op:'paid',paid:Math.round(Number(paid)*100)})}}>
        <label>{dateLabel(data.start)} tarihinden beri aldığın toplam para (TL)
          <input required inputMode="decimal" name="paid" defaultValue={String(data.paid/100).replace('.',',')} pattern="[0-9]{1,9}([.,][0-9]{1,2})?" /></label>
        <p>Bu işlem sadece kaydı günceller.</p>
        <div className={s.line}><button type="button" className={s.action} onClick={close}>Vazgeç</button><button className="button primary" disabled={busy}>Kaydet</button></div>{warning}</form></Modal>}
    {dialog?.kind==='share'&&<Report summary={dialog.summary} weekly={dialog.weekly} close={close}/>}
  </section>;
}

function Report({summary,weekly,close}:{summary:Summary;weekly:boolean;close:()=>void}){
  const [week,setWeek]=useState(weekly);
  const [ready,setReady]=useState<{file:File;url:string;week:boolean}>();
  const [error,setError]=useState('');
  useEffect(()=>{
    let url='',disposed=false;
    reportFile(summary,week).then(file=>{
      if(disposed)return;
      url=URL.createObjectURL(file);setReady({file,url,week});
    }).catch(()=>{if(!disposed)setError('Görsel hazırlanamadı.')});
    return()=>{disposed=true;if(url)URL.revokeObjectURL(url)};
  },[week,summary]);
  return <Modal title="Raporu paylaş" onClose={close}><div className={s.dialog}>
    <div className={s.line}>{['Günlük','Haftalık'].map((label,i)=><button className={s.action} key={label} aria-pressed={week===!!i} onClick={()=>{setWeek(!!i);setError('')}}>{label}</button>)}</div>
    {ready?.week===week?<><Image unoptimized className={s.preview} src={ready.url} alt={week?'Haftalık rapor':'Günlük rapor'} width="320" height="320"/>
      <div className={s.line}><a href={ready.url} download={ready.file.name} className={s.action}><Download size={16}/> Görseli indir</a>
        {navigator.canShare?.({files:[ready.file]})&&<button className="button primary" onClick={async()=>{
          try{await navigator.share({files:[ready.file]})}catch(e){if((e as Error).name!=='AbortError')setError('Görseli indirip WhatsApp’tan gönderebilirsin.')}
        }}><Share2 size={16}/> Paylaş</button>}</div></>:!error&&<p>Görsel hazırlanıyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </div></Modal>;
}
