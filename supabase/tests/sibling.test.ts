import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('sibling room: grants, pairing, time union, goals, messages and tasks',async()=>{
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
  const device='a'.repeat(64),pc='b'.repeat(64),code='c'.repeat(64),code2='d'.repeat(64);
  const desktop='1'.repeat(64),calendar='2'.repeat(64),race='3'.repeat(64);
  const board=async(hash:string)=>(await db.query<{v:null|{enabled:boolean;days:unknown[];name:string}}>(
    'select public.yks_desktop_race($1) v',[hash])).rows[0].v;
  await assert.rejects(db.query("insert into private.time_devices(token_hash,user_id,kind,race_read_hash) values($1,$2,'watch',$3)",[desktop,owner,race]),/desktop_race_only/);
  await db.query("insert into private.time_devices(token_hash,user_id,kind,calendar_read_hash,race_read_hash) values($1,$2,'desktop',$3,$4)",[desktop,owner,calendar,race]);
  await assert.rejects(db.query('update private.time_devices set race_read_hash=calendar_read_hash'),/desktop_race_only/);
  type Score={ok:boolean;room:boolean;today:string;days:{kid:number;me:number;kidGoal:number}[];tasks:{done:boolean}[];devices?:unknown;myLive:boolean};
  const rpc=async(data:object,token:string|null=null,key:string|null=null,actor=owner)=>
    (await db.query<{v:Score}>('select public.yks_sibling_exchange($1,$2,$3,$4) v',[token?null:actor,token,key,JSON.stringify(data)])).rows[0].v;
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(rpc({op:'open'}),/permission denied/);
    await assert.rejects(board(race),/permission denied/);
    await assert.rejects(db.query('select * from private.sibling_room'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  assert.equal((await rpc({op:'open'},null,null,other)).ok,false);
  assert.equal((await rpc({op:'open'})).room,false);
  for(const wrong of [desktop,calendar,pc,device])assert.equal(await board(wrong),null);
  assert.deepEqual(await board(race),{enabled:false});
  const cfg={me:360,kid:40,name:'Test',alias:'Ben',weekly:120,bonus:10,gift:'Test',lock:false,enabled:true};
  await rpc({op:'settings',settings:cfg});
  const {today}=await rpc({op:'issue',slot:'android'},null,code);
  assert(!(await rpc({op:'pair',slot:'windows',build:2},device,code)).ok);
  assert((await rpc({op:'pair',slot:'android',build:2},device,code)).ok);
  assert(!(await rpc({op:'pair',slot:'android',build:2},pc,code)).ok);
  assert(!(await rpc({op:'settings',settings:cfg},device)).ok);
  await rpc({op:'issue',slot:'windows'},null,code2);
  assert((await rpc({op:'pair',slot:'windows',build:2},pc,code2)).ok);
  const id=randomUUID();
  await rpc({op:'task',title:'Kitap',id,day:today});
  await db.exec('reset role');
  await db.exec("update private.sibling_room set started=started-1;update private.sibling_goal set day=day-1");
  await db.query("insert into public.study_sessions(id,user_id,mode,status,started_at,active_since,target_seconds) values($1,$2,'countdown','running',now()-interval '1 hour',now()-interval '1 hour',1200)",[id,owner]);
  await db.query("insert into public.study_intervals(user_id,session_id,started_at) values($1,$2,now()-interval '1 hour')",[owner,id]);
  await db.exec('set role service_role');
  const t=Math.floor(Date.now()/1000)-1300;
  const sync={op:'sync',live:false,build:2,spans:[[t,t+600]],marks:[{id,done:true}]};
  await rpc(sync,device);await rpc(sync,device);
  const view=await rpc({...sync,spans:[[t+300,t+900]],marks:[]},pc);
  assert.equal(view.days.reduce((n,r)=>n+r.kid,0),900);
  assert.equal(view.days.reduce((n,r)=>n+r.me,0),1200);
  assert.equal(view.myLive,false);
  assert(view.tasks[0].done&&!view.devices&&!JSON.stringify(view).includes(owner));
  const changed=await rpc({op:'settings',settings:{...cfg,kid:30}});
  assert.deepEqual(changed.days.map(d=>d.kidGoal),[40,30]);
  const snapshot=await board(race);
  assert.deepEqual(snapshot?.days,changed.days);
  assert.equal(snapshot?.name,cfg.name);
  assert.deepEqual(Object.keys(snapshot!).sort(),['asOf','days','enabled','kidLive','myLive','name']);
  await rpc({op:'settings',settings:{...cfg,enabled:false}});
  assert.deepEqual(await board(race),{enabled:false});
  await db.exec('reset role;update private.time_devices set race_read_hash=null;set role service_role');
  assert.equal(await board(race),null);
  await rpc({op:'revoke',slot:'android'});
  assert(!(await rpc(sync,device)).ok);assert((await rpc(sync,pc)).ok);
  assert((await rpc({op:'leave'},pc)).ok);assert(!(await rpc(sync,pc)).ok);
 }finally{await db.close()}
});
