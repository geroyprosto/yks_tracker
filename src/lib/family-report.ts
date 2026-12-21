export type Totals={seconds:number;questions:number;amount:number};
export type Summary={date:string;monday:string;asOf:string;days:(Totals&{date:string;recorded:boolean})[];week:Totals;balance:number};
export type Slot='mother'|'father';
type Device={connected:boolean;seen:string|null;expires:string|null};
export type FamilyData={live:Summary;report:Summary|null;paid:number;start:string;devices:Partial<Record<Slot,Device>>};
export const amount=(value:number)=>(value/100).toLocaleString('tr-TR',{minimumFractionDigits:value%100?2:0,maximumFractionDigits:2})+' TL';
export function duration(sec:number){
  const hours=Math.floor(sec/3600),minutes=Math.floor(sec%3600/60);
  if(!hours&&!minutes&&sec>0)return sec+' sn';
  return [hours?hours+' sa':'',minutes||!hours?minutes+' dk':''].filter(Boolean).join(' ');
}
export const dateLabel=(iso:string)=>new Date(iso+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'long',timeZone:'Europe/Istanbul'});
export const timeLabel=(iso:string)=>new Date(iso).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'});
export const dayLabel=(iso:string)=>new Date(iso+'T12:00:00Z').toLocaleDateString('tr-TR',{weekday:'long',timeZone:'Europe/Istanbul'});

// The image is prepared locally, never uploaded to an external rendering service.
export async function reportFile(summary:Summary,weekly:boolean){
  const d=summary.days[summary.days.length-1];
  const stats=weekly?summary.week:d;
  const canvas=document.createElement('canvas');
  canvas.width=1080;
  canvas.height=weekly?920+summary.days.length*81:1030;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Canvas');
  const ink='#073e38',secondary='#3e625c';
  const write=(text:string,x:number,y:number,size:number,bold=false,right=false,color=ink,width=934)=>{
    ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif';
    ctx.fillStyle=color;ctx.textAlign=right?'right':'left';
    ctx.fillText(text,x,y,width);
  };
  ctx.fillStyle='#f6f9ee';ctx.fillRect(0,0,canvas.width,canvas.height);
  const pig=new Image();
  pig.src='/aile/kumbara.png';
  try{await pig.decode();ctx.drawImage(pig,709,115,295,295)}catch{/* still produce a text-only report */}
  write('YKSİM   /   Ailem',72,96,36,true);
  write((weekly?dateLabel(summary.monday)+' – ':'')+dateLabel(summary.date)+'  ·  '+timeLabel(summary.asOf),1008,96,32,false,true,secondary,610);
  write(weekly?'Haftalık kazanç':'Günlük kazanç',72,222,44,false,false,secondary);
  write(amount(stats.amount),65,358,116,true,false,ink,643);
  ctx.fillStyle='#dceee2';ctx.beginPath();ctx.roundRect(62,444,956,210,38);ctx.fill();
  write('Çözülen soru',106,514,35,false,false,secondary);
  write('Çalışma süresi',574,514,35,false,false,secondary);
  write(stats.questions.toLocaleString('tr-TR'),104,604,66,true,false,ink,425);
  write(duration(stats.seconds),572,604,66,true,false,ink,414);
  if(weekly){
    summary.days.forEach((row,i)=>{
      const y=745+i*81;
      write(dayLabel(row.date),72,y,36,true,false,ink,245);
      if(row.recorded){
        write(row.questions.toLocaleString('tr-TR')+' soru',530,y,34,false,true,secondary,208);
        write(duration(row.seconds),782,y,34,false,true,secondary,240);
        write(amount(row.amount),1008,y,35,true,true,ink,216);
      }else write('Kayıt yok',1008,y,34,false,true,secondary);
    });
  }else{
    write(stats.questions.toLocaleString('tr-TR')+' soru × 1 TL',72,765,39);
    write(amount(stats.questions*100),1008,765,43,true,true);
    write('Çalışma · 10 TL / saat',72,849,39);
    write(amount(stats.amount-stats.questions*100),1008,849,43,true,true);
  }
  const y=canvas.height-114;
  ctx.fillStyle=ink;ctx.fillRect(0,y,1080,114);
  write(weekly?(summary.balance<0?'Fazla ödeme':'Ödenecek toplam'):'Bu hafta',72,y+72,37,true,false,'#fff');
  write(amount(weekly?Math.abs(summary.balance):summary.week.amount),1008,y+74,49,true,true,'#fff',532);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('PNG');
  return new File([blob],'YKSIM-'+summary.date+(weekly?'-hafta':'-gun')+'.png',{type:'image/png'});
}
