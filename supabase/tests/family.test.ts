import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('family totals, immutable report and independent one-use read-only devices',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;`);
  const dir=new URL('../migrations/',import.meta.url);
  for(const name of (await readdir(dir)).filter(x=>x.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(name,dir),'utf8'));
  const owner=randomUUID(),other=randomUUID();
  for(const who of [owner,other]){
    await db.query('insert into auth.users(id) values($1)',[who]);
    await db.query("insert into public.classroom_accounts(id,name,email,role,status) values($1,'Test',$2,'student','approved')",[who,who+'@example.invalid']);
    await db.query("insert into public.profiles(user_id) values($1) on conflict do nothing",[who]);
  }
  await db.query("insert into public.owner_allowlist(user_id) values($1)",[owner]);
  const device='a'.repeat(64),dad='b'.repeat(64),code='c'.repeat(64),code2='d'.repeat(64);
  type Summary={days:{questions:number;seconds:number;amount:number}[];week:{questions:number;seconds:number;amount:number};balance:number};
  type Payload={ok:boolean;live:Summary;report:Summary;devices?:unknown};
  const rpc=async(op:string,actor:string|null=null,token:string|null=null,slot:string|null=null,invite:string|null=null,paid:number|null=null)=>
    (await db.query<{v:Payload}>('select public.yks_family_exchange($1,$2,$3,$4,$5,$6) v',[actor,token,op,slot,invite,paid])).rows[0].v;
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(rpc('open',owner),/permission denied/);
    await assert.rejects(db.query('select * from private.family_devices'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  assert.equal((await rpc('open',other)).ok,false);
  assert((await rpc('issue',owner,null,'mother',code)).ok);
  assert((await rpc('issue',owner,null,'father',code2)).ok);
  assert(!(await rpc('pair',null,dad,null,'0'.repeat(64))).ok);
  assert((await rpc('pair',null,device,null,code)).ok);
  assert(!(await rpc('pair',null,dad,null,code)).ok);
  assert(!(await rpc('issue',owner,null,'mother','f'.repeat(64))).ok);
  assert(!(await rpc('paid',null,device,null,null,100)).ok);
  assert(!(await rpc('open',owner,device)).ok);
  await db.exec('reset role');
  await db.exec("update private.family_devices set expires_at=now()-interval '1 second' where slot='father'");
  assert(!(await rpc('pair',null,dad,null,code2)).ok);
  await rpc('issue',owner,null,'father',code2);
  assert((await rpc('pair',null,dad,null,code2)).ok);
  const day="(now() at time zone 'Europe/Istanbul')::date";
  for(const who of [owner,other])await db.query("insert into public.practice_entries(user_id,practice_date,exam,subject,question_count,test_count) values($1,"+day+",'TYT','Gizli',120,3)",[who]);
  await db.query("insert into public.manual_study_entries(user_id,study_date,subject,duration_seconds) values($1,"+day+",'Gizli',12600)",[owner]);
  const v=await rpc('sync',null,device);
  assert.deepEqual(v.live.week,{questions:120,seconds:12600,amount:15500});
  assert(!v.devices && !JSON.stringify(v).includes('Gizli')&&!JSON.stringify(v).includes(owner));
  await db.exec('select private.family_evening();update public.practice_entries set question_count=121;select private.family_evening()');
  const late=await rpc('sync',null,dad);
  assert.equal(late.live.week.amount,15600);
  assert.equal(late.report.week.amount,15500);
  assert.equal((await rpc('paid',owner,null,null,null,1100)).live.balance,14500);
  await rpc('revoke',owner,null,'mother');
  assert(!(await rpc('sync',null,device)).ok);
  assert((await rpc('sync',null,dad)).ok);
  assert((await rpc('leave',null,dad)).ok);
  assert(!(await rpc('sync',null,dad)).ok);
  const id=randomUUID();
  await db.exec("update private.family_book set start_day='2025-01-06',paid=0");
  await db.query("insert into public.study_sessions(id,user_id,mode,status,started_at,active_since,target_seconds) values($1,$2,'countdown','running','2025-01-06 23:50+03','2025-01-06 23:50+03',1800)",[id,owner]);
  await db.query("insert into public.study_intervals(user_id,session_id,started_at) values($1,$2,'2025-01-06 23:50+03')",[owner,id]);
  const split=(await db.query<{v:Summary}>("select private.family_totals($1,'2025-01-07 13:00+03') v",[owner])).rows[0].v;
  assert.deepEqual(split.days.map(d=>d.seconds),[600,1200]);
  assert.equal(split.week.amount,500);
  const next=(await db.query<{v:Summary}>("select private.family_totals($1,'2025-01-13 13:00+03') v",[owner])).rows[0].v;
  assert.equal(next.week.amount,0);
  assert.equal(next.balance,500);
 }finally{await db.close()}
});
