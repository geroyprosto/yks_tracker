'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,Download,Monitor,RefreshCw,Smartphone,Target,MessageCircle,History,ListChecks,MonitorSmartphone} from 'lucide-react';
import {clock,defaults,kuromiVersion,result,showPct,type Goals,type Period,type Platform,type Race,type Task} from '@/lib/sibling';
import {Modal} from './modal';
import s from './sibling-race.module.css';

const platforms={android:'Telefon',windows:'Bilgisayar'};
const localDate=(value:string)=>new Date(value).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const dateLabel=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'short'});
type Command={op:string;[k:string]:unknown};
function duration(minutes:number){
 const h=Math.floor(minutes/60),m=minutes%60;
 return [h&&h+' sa',m&&m+' dk'].filter(Boolean).join(' ')||'0 dk';
}
function Board({race,onManage}:{race:Race;onManage?:()=>void}){
 const [period,periodTo]=useState<Period>('Bugün');
 const [current,setCurrent]=useState({asOf:race.asOf,tick:0});
 const tick=current.asOf===race.asOf?current.tick:0;
 useEffect(()=>{
   if(!race.myLive&&!race.kidLive)return;
   const id=setInterval(()=>setCurrent(prev=>({asOf:race.asOf,tick:prev.asOf===race.asOf?Math.min(prev.tick+1,14):1})),1000);
   return ()=>clearInterval(id);
 },[race.asOf,race.myLive,race.kidLive]);
 const days=race.days.slice(),last=days.at(-1)!;
 days[days.length-1]={...last,me:last.me+(race.myLive?tick:0),kid:last.kid+(race.kidLive?tick:0)};
 const r=result(days,period);
 const leader=r.lead>0?'Sen öndesin':r.lead<0?race.settings.name+' önde':r.kid?'Berabere':'İlk turu kim başlatacak?';
 const gap=Math.abs(r.p1-r.p2);
 function lane(name:string,seconds:number,target:number,pct:number,live:boolean,child:boolean){
  const left=Math.ceil(target-seconds/60);
  const progress=Math.min(100,pct);
  return <div data-player={child?'pink':'cyan'}>
    <div data-row="player"><b>{child?(<svg viewBox="0 0 32 32" width="28" height="28" fill="none" aria-hidden="true">
 <path d="M16 28C10 24 2 18 2 11.2 2 3.9 11.6 1 16 8c4.4-7 14-4.1 14 3.2C30 18 22 24 16 28Z" fill="#f6409d" stroke="#ffb5dc" strokeWidth="1.35"/>
 <path d="M4 11.5C4 5.4 12 3 16 10c4-7 12-4.6 12 1.5 0 4.6-7 10.2-12 13.5-5-3.3-12-8.9-12-13.5Z" fill="#ff76be"/>
 <path d="M7 12a4 4 0 0 1 4-4" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"/>
 <path d="m23 11 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="#fff"/>
</svg>):(<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
 <path d="m17 2-13 16h10l-3 12 17-19H17l4-9z" fill="#32dcd8" stroke="#a5ffff" strokeWidth="1.7" strokeLinejoin="round"/>
 <path d="m17 3-11 14h5l9-14Zm-2 11h8l-9 10 4-8z" fill="#82fff2"/>
 <path d="m7 2 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm18 18 1.3 3.7L30 25l-3.7 1.3L25 30l-1.3-3.7L20 25l3.7-1.3Z" fill="#c2ffff"/>
</svg>)}{name}</b>
      {live&&<small data-live="">Çalışıyor</small>}<strong>{showPct(pct)}</strong>
    </div>
    <div data-trackline="" role="progressbar" aria-label={name+' hedefi'} aria-valuenow={Math.round(progress)} aria-valuetext={showPct(pct)}>
      <i style={{width:progress+'%'}} data-shine={seconds>0}/>
    </div>
    <div data-row="time"><small><b>{clock(seconds)}</b> / {duration(target)}</small>
      <small data-met={left<=0}>{left>0?duration(left)+' kaldı':'✓ Hedef tamam'}</small>
    </div>
  </div>
 }
 return <div className={s.board}>
  <div data-head="">
   <h2><svg viewBox="0 0 48 48" width="38" height="38" fill="none" aria-hidden="true">
 <path d="M13 12H5c0 9 5 13 13 13m17-13h8c0 9-5 13-13 13" stroke="#ffb344" strokeWidth="3.2" strokeLinejoin="round"/>
 <path d="M22 27h4v7l7 4H15l7-4z" fill="#ffb23e"/>
 <path d="M11 8h26c0 14-5 22-13 22S11 22 11 8z" fill="#ff9737"/>
 <path d="M11 8h24c-1 13-7 19-14 19-6 0-10-10-10-19z" fill="#ffce49"/>
 <path d="M14 12q.6 5 3 9" stroke="#fff6a7" strokeWidth="2.4" strokeLinecap="round"/>
 <rect x="9" y="6" width="30" height="5" rx="2.5" fill="#fff096"/>
 <path d="m24 12 2.1 4.2 4.6.6-3.4 3.3.8 4.6-4.1-2.2-4.1 2.2.8-4.6-3.4-3.3 4.6-.6z" fill="#fffbe3"/>
 <rect x="14" y="36" width="20" height="6" rx="2.5" fill="#f18938"/>
 <path d="M16 37h16" stroke="#ffe282" strokeWidth="2.8" strokeLinecap="round"/>
 <path d="m6 23 1.4 4.6L12 29l-4.6 1.4L6 35l-1.4-4.6L0 29l4.6-1.4zM42 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="#ffeaa6"/>
</svg> Kardeşler yarışı</h2>
   <div data-switch="">{(['Bugün','Hafta','Ay'] as const).map(p=><button key={p} aria-pressed={period===p} onClick={()=>periodTo(p)}>{p}</button>)}</div>
   {onManage&&<button data-manage="" onClick={onManage}>Yönet <ArrowRight size={15}/></button>}
  </div>
  <div data-lanes="">{lane('Sen',r.me,r.myGoal,r.p1,race.myLive,false)}{lane(race.settings.name,r.kid,r.kidGoal,r.p2,race.kidLive,true)}</div>
  <div data-row="lead"><b><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="#ffd275" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.8 16.5 2 6.5l5.8 4L12 4l4.2 6.5 5.8-4-2.8 10Z" fill="#f2a42d"/><path d="M6 20h12"/><circle cx="12" cy="12" r="1" fill="white"/></svg>{leader}</b>
   {gap>0&&<span>{gap<0.1?'<0,1':gap.toLocaleString('tr-TR',{maximumFractionDigits:1})} puan fark</span>}
  </div>
 </div>
}

function GoalForm({initial,save,busy}:{initial:Goals;save:(g:Goals)=>void;busy:boolean}){
 return <form className={s.form} onSubmit={e=>{
   e.preventDefault();const fields=new FormData(e.currentTarget);
   const str=(n:string)=>String(fields.get(n)).trim();
   save({me:+str('me'),kid:+str('kid'),weekly:+str('weekly'),bonus:+str('bonus'),alias:str('alias'),name:str('name'),
     gift:str('gift'),enabled:fields.has('enabled'),lock:fields.has('lock')});
 }}>
  <label>Senin görünen adın<input required name="alias" maxLength={22} defaultValue={initial.alias}/></label>
  <label>Kardeşinin adı<input required name="name" maxLength={22} defaultValue={initial.name}/></label>
  <label>Senin hedefin (dk/gün)<input required name="me" type="number" min={1} max={1440} defaultValue={initial.me}/></label>
  <label>Kardeşinin hedefi (dk/gün)<input required name="kid" type="number" min={1} max={1440} defaultValue={initial.kid}/></label>
  <label>Haftalık Kuromi hedefi (dk)<input required name="weekly" type="number" min={1} max={1500} defaultValue={initial.weekly}/></label>
  <label>Günlük hedef bonusu (altın)<input required name="bonus" type="number" min={0} max={500} defaultValue={initial.bonus}/></label>
  <label className={s.full}>Haftanın ödülü<input required name="gift" maxLength={58} defaultValue={initial.gift}/></label>
  <label className={s.check}><input name="enabled" type="checkbox" defaultChecked={initial.enabled}/> Yarışı göster</label>
  <label className={s.check}><input name="lock" type="checkbox" defaultChecked={initial.lock}/> Görev düzenlerken aile PIN’i iste</label>
  <small className={s.full}>Hedefler bugünden itibaren geçerli. Yarış yalnızca sayaç süresini sayar. Haftalık ödül ve bonus Kuromi’deki kişisel ödüllere eklenir.</small>
  <button disabled={busy} className={s.save}>Ayarları kaydet</button>
 </form>
}

export function SiblingRace({onManage}:{onManage?:()=>void}){
 const [data,set]=useState<Race>();
 const [busy,waiting]=useState(false),gate=useRef(false);
 const [error,fail]=useState(''),[info,tell]=useState('');
 const [invite,pair]=useState<{slot:Platform;code:string}>();
 const [edit,select]=useState<Task>();
 const [tab,choose]=useState('Cihazlar');
 const call=useCallback(async(input:Command,quiet=false)=>{
  if(gate.current)return false;
  gate.current=true;
  if(!quiet){waiting(true);tell('')}
  try{
   const response=await fetch('/api/sibling',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),cache:'no-store',signal:AbortSignal.timeout(12000)});
   const next=await response.json();
   if(!response.ok||!next.ok)throw Error(response.status===409?'Kayıt değişti. Yenile ve tekrar dene.':'Bağlantıyı veya alanları kontrol et.');
   fail('');
   if(input.op==='update'){window.location.assign(next.url);return true}
   set(next);
   if(input.op==='issue')pair({slot:input.slot as Platform,code:next.code});
   else if(!quiet&&input.op!=='open')tell(input.op==='revoke'?'Bağlantı kaldırıldı.':'Kaydedildi. Bağlı cihazlar bir sonraki eşitlemede alacak.');
   return true;
  }catch(e){fail(e instanceof Error?e.message:'Güncellenemedi.');return false}
  finally{gate.current=false;if(!quiet)waiting(false)}
 },[]);
 const pairing=!!invite;
 useEffect(()=>{
   const refresh=()=>{if(!document.hidden)void call({op:'open'},true)};
   refresh();
   const handle=setInterval(refresh,pairing?4500:data?.room?15000:90000);
   document.addEventListener('visibilitychange',refresh);
   window.addEventListener('online',refresh);
   window.addEventListener('yksim:score',refresh);
   return()=>{clearInterval(handle);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);window.removeEventListener('yksim:score',refresh)};
 },[call,pairing,data?.room]);
 const connected=!!data?.room&&Object.values(data.devices).some(d=>d?.connected);
 const refresh=<button disabled={busy} onClick={()=>void call({op:'open'})}><RefreshCw size={15}/> Yenile</button>;
 if(onManage&&!data?.settings?.enabled)return null;
 if(!data)return <div className={s.root}>{error||'Kardeşler yarışı yükleniyor…'} {error&&refresh}</div>;
 const cfg=data.settings||defaults;
 const board=data.room&&cfg.enabled&&data.days.length>0?<Board race={data} onManage={onManage}/>:null;
 if(onManage)return <div className={s.root}>{board}{error&&<small>Son kayıt gösteriliyor. {refresh}</small>}</div>;
 const days=data.days||[],past=days.slice(0,-1).reverse();
 const wins=past.map(d=>result([d],'Bugün').lead);
 return <section className={s.root} aria-label="Kardeşim">
  {board}
  <div className={s.panel}>
   <div className={s.line}><h2>Kuromi Akademi · {cfg.name}</h2>{refresh}</div>
   {!connected&&<p>Henüz cihaz bağlı değil. Telefon ve bilgisayar için ayrı kod al. Herkesin puanı kendi hedefine göre hesaplanır.</p>}
   <div className={s.nav}>{['Cihazlar','Hedef ve ödül','Görevler','Mesaj','Geçmiş'].map((t,i)=>{
     const Icon=[MonitorSmartphone,Target,ListChecks,MessageCircle,History][i];
     return <button key={t} aria-label={t} onClick={()=>{choose(t);tell('')}} aria-pressed={t===tab}><Icon size={18}/><span>{i===1?'Hedefler':t}</span></button>
    })}</div>
   {error&&<p role="alert">{error}</p>}{info&&<p role="status">{info}</p>}
   {tab==='Cihazlar'&&<>
    {(Object.keys(platforms) as Platform[]).map(slot=>{
      const d=data.devices?.[slot];
      return <div key={slot} className={s.device}>
       {slot==='android'?<Smartphone size={24}/>:<Monitor size={24}/>}
       <div><b>{platforms[slot]}</b><small>{d?.connected?'Sürüm '+kuromiVersion(slot,d.build)+(d.build!==null&&d.build<data.releases[slot]?' · Güncelleme var':'')+' · '+localDate(d.seen!):d?.expires?'Kod bekleniyor':'Henüz bağlı değil'}</small></div>
       <button disabled={busy} onClick={()=>void call({op:'update',slot})}><Download size={15}/>{slot==='android'?'APK':'EXE'} indir</button>
       {d?.connected?<button disabled={busy} onClick={()=>{if(confirm(platforms[slot]+' bağlantısı kaldırılsın mı?'))void call({op:'revoke',slot})}}>Bağlantıyı kes</button>:
        <button disabled={busy} className={s.save} onClick={()=>void call({op:'issue',slot})}>{d?'Yeni kod':'Bağla'}</button>}
      </div>
    })}
    <small>Kuromi’de Ayarlar → Aile ayarları → YKSİM’e bağla. Müzik paketi bir kez eklenir. Güncellemelerde uygulamayı kaldırma.</small>
   </>}
   {tab==='Hedef ve ödül'&&<GoalForm initial={cfg} busy={busy} save={settings=>void call({op:'settings',settings})}/>}
   {!data.room&&['Görevler','Mesaj','Geçmiş'].includes(tab)&&<p>Önce hedefleri kaydet veya cihaz bağla.</p>}
   {data.room&&tab==='Görevler'&&<>
    <form key={edit?.id||data.today} className={s.task} onSubmit={async e=>{
      e.preventDefault();const form=e.currentTarget,f=new FormData(form);
      if(await call({op:'task',title:f.get('title'),day:f.get('day'),id:edit?.id||crypto.randomUUID()})){form.reset();select(undefined)}
    }}>
     <input name="title" aria-label="Görev" required maxLength={70} defaultValue={edit?.title} placeholder="Örneğin 10 sayfa kitap oku"/>
     <input type="date" name="day" aria-label="Görev tarihi" required min={data.today} max={new Date(new Date(data.today).getTime()+90*86400000).toISOString().slice(0,10)} defaultValue={edit?.day||data.today}/>
     <button disabled={busy} className={s.save}>{edit?'Kaydet':'Gönder'}</button>{edit&&<button type="button" onClick={()=>select(undefined)}>Vazgeç</button>}
    </form>
    {data.tasks.map(t=><div key={t.id} className={s.device}><div><b>{t.title}</b><small>{dateLabel(t.day)} · {t.done?'Tamamlandı':t.day<data.today?'Süresi geçti':'Bekliyor'}</small></div>
     {!t.done&&<><button onClick={()=>select(t)}>Düzenle</button><button disabled={busy} onClick={()=>{if(confirm('Görev kaldırılsın mı?'))void call({op:'remove',id:t.id})}}>Kaldır</button></>}</div>)}
    {!data.tasks.length&&<small>Gönderdiğin görevleri ve tamamlanma durumunu burada göreceksin.</small>}
   </>}
   {data.room&&tab==='Mesaj'&&<>
    <form className={s.task} onSubmit={e=>{e.preventDefault();void call({op:'note',note:new FormData(e.currentTarget).get('note')})}}>
     <input name="note" maxLength={120} required aria-label="Motivasyon mesajı" placeholder="Bugün de çok iyi gidiyorsun!"/>
     <button disabled={busy} className={s.save}>Gönder</button>
    </form>
    <button disabled={busy} onClick={()=>void call({op:'note',note:'20 dakika birlikte çalışalım mı?'})}>20 dakikalık tura davet et</button>
    {data.note&&<p>Sen · {data.note} <button onClick={()=>void call({op:'note',note:''})}>Kaldır</button></p>}
    {data.reply&&<p>{cfg.name} · {data.reply} <small>{localDate(data.replyAt!)}</small></p>}
   </>}
   {tab==='Geçmiş'&&data.room&&<>
    <p>Son {past.length} günde galibiyetler · Sen {wins.filter(n=>n>0).length} · {cfg.name} {wins.filter(n=>n<0).length}</p>
    {!past.length&&<small>Tamamlanan günler yarından itibaren burada görünür.</small>}
    <div className={s.history}>{past.map(d=>{
     const r=result([d],'Bugün');
     return <div key={d.day}>
      <div className={s.line}><b>{dateLabel(d.day)}</b><small>{r.lead>0?'Sen kazandın':r.lead<0?cfg.name+' kazandı':r.me?'Berabere':'Çalışma yok'}</small></div>
      <div data-player="cyan">Sen <i><em style={{width:Math.min(r.p1,100)+'%'}}/></i>{showPct(r.p1)}</div>
      <div data-player="pink">{cfg.name}<i><em style={{width:Math.min(r.p2,100)+'%'}}/></i>{showPct(r.p2)}</div>
     </div>
    })}</div>
   </>}
  </div>
  {invite&&<Modal title={platforms[invite.slot]+' bağlantısı'} onClose={()=>pair(undefined)}>
   {data.devices?.[invite.slot]?.connected?<p><Check size={16}/> Cihaz bağlandı.</p>:data.devices?.[invite.slot]?.expires?<><p>Kuromi Akademi’de Aile ayarlarına bu tek kullanımlık kodu gir. 10 dakika geçerlidir.</p>
    <code className={s.code}>{invite.code.match(/.{4}/g)?.join(' ')}</code>
    <button onClick={async()=>{if(await call({op:'revoke',slot:invite.slot}))pair(undefined)}}>Kodu iptal et</button></>:<p>Kodun süresi doldu.</p>}
   {error&&<p role="alert">{error}</p>}
  </Modal>}
 </section>
}
