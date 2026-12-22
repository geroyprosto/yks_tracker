export type Platform='android'|'windows';
export function kuromiVersion(slot:Platform,build:number|null){
 if(build===null)return '—';
 if(slot==='android'&&build===4)return '2.2';
 if(slot==='android'&&build===3)return '2.1';
 return build===2?'2.0':String(build);
}
export type Goals={me:number;kid:number;alias:string;name:string;weekly:number;gift:string;bonus:number;lock:boolean;enabled:boolean};
export type Row={day:string;me:number;kid:number;myGoal:number;kidGoal:number;bonus:number};
export type Task={id:string;day:string;title:string;done:boolean};
export type Race={room:boolean;today:string;asOf:string;days:Row[];settings:Goals;tasks:Task[];note:string;reply:string;replyAt:string|null;
 myLive:boolean;kidLive:boolean;devices:Partial<Record<Platform,{connected:boolean;expires:string|null;seen:string|null;build:number|null}>>;releases:Record<Platform,number>};
export const defaults:Goals={me:360,kid:40,name:'Kardeşim',alias:'YKSİM',weekly:100,gift:'Annemden bir sürpriz',lock:false,bonus:10,enabled:true};
export type Period='Bugün'|'Hafta'|'Ay';
export function result(days:Row[],period:Period){
 const today=days.at(-1)!.day,start=new Date(today+'T12:00:00Z');
 if(period==='Hafta')start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
 if(period==='Ay')start.setUTCDate(1);
 const from=start.toISOString().slice(0,10);
 const totals=days.filter(d=>d.day>=from).reduce((a,d)=>({me:a.me+d.me,kid:a.kid+d.kid,myGoal:a.myGoal+d.myGoal,kidGoal:a.kidGoal+d.kidGoal}),{me:0,kid:0,myGoal:0,kidGoal:0});
 const diff=totals.me*totals.kidGoal-totals.kid*totals.myGoal;
 return {...totals,lead:Math.sign(diff),p1:100*totals.me/(60*totals.myGoal),p2:100*totals.kid/(60*totals.kidGoal)};
}
export const showPct=(v:number)=>'%'+v.toLocaleString('tr-TR',{maximumFractionDigits:1});
export const clock=(n:number)=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
