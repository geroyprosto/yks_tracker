import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('device time exchange is owner scoped, replay-safe and independent of an active timer',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to anon,authenticated,service_role;`);
    const dir=new URL('../migrations/',import.meta.url);
    for(const name of (await readdir(dir)).filter(x=>x.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(name,dir),'utf8'));
    const owner=randomUUID(), active=randomUUID(), watch='a'.repeat(64), pc='b'.repeat(64);
    await db.query('insert into auth.users(id) values($1)',[owner]);
    await db.query("insert into public.classroom_accounts(id,name,email,role,status) values($1,'Test','test@example.invalid','student','approved')",[owner]);
    await db.query("insert into public.owner_allowlist(user_id) values($1)",[owner]);
    await db.query("insert into private.time_devices values($1,$3,'watch'),($2,$3,'desktop')",[watch,pc,owner]);
    await db.query("insert into public.study_sessions(id,user_id,title,started_at,active_since) values($1,$2,'local private title',now(),now())",[active,owner]);
    const start='2026-01-01T10:00:00Z',end='2026-01-01T10:35:00Z';
    const record={id:randomUUID(),kind:'timer',source:'watch',seconds:1500,start,end,
      intervals:[{start,end:'2026-01-01T10:10:00Z'},{start:'2026-01-01T10:20:00Z',end}]};
    const call=async(key:string,body:unknown)=>(await db.query<{v:{ok:boolean;version:number;records:typeof record[]}}>(
      'select public.yks_exchange_study_time($1,$2) as v',[key,JSON.stringify(body)])).rows[0].v;
    const check={op:'check',cursor:0};
    const exchange={op:'exchange',since:'2026-02-02T00:00:00Z',after:null,records:[]};
    const post={op:'watch',record};
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(call(watch,post),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal((await call(pc,check)).version,0);
    assert.equal((await call('c'.repeat(64),post)).ok,false);
    assert.equal((await call(watch,exchange)).ok,false);
    assert.equal((await call(pc,post)).ok,false);
    assert.equal((await call(watch,post)).ok,true);
    const version=(await call(pc,check)).version;
    assert(version>0);
    assert.equal((await call(watch,post)).ok,true);
    const push={op:'push',records:[{...record,id:randomUUID(),source:'desktop'},
      {id:randomUUID(),source:'desktop',kind:'manual',start:'2026-02-15',end:'2026-02-15',seconds:1200,intervals:[]}]};
    for(let i=0;i<2;i++)assert.equal((await call(pc,push)).ok,true);
    assert.equal((await call(pc,check)).version,version);
    const page=await call(pc,exchange);
    assert.equal(page.records.length,1);
    assert.equal(page.records[0].seconds,1500);
    assert.equal(page.records[0].intervals.length,2);
    assert.equal(page.records[0].source,'watch');
    assert.equal(page.records[0].id,record.id);
    assert(!JSON.stringify(page).includes('private title'));
    for(const seconds of [9900,10800,10801]){
      const examStart='2026-01-04T09:00:00Z';
      const end=new Date(Date.parse(examStart)+seconds*1000).toISOString();
      const exam={...record,id:randomUUID(),start:examStart,seconds,end,intervals:[{start:examStart,end}]};
      const submit=()=>call(watch,{op:'watch',record:exam});
      if(seconds>10800)await assert.rejects(submit(),/INVALID_INPUT/);
      else {
        assert((await submit()).ok);
        assert((await submit()).ok);
        const stored=(await call(pc,exchange)).records.filter(r=>r.id===exam.id);
        assert.deepEqual(stored.map(r=>r.seconds),[seconds]);
      }
    }
    await db.exec('reset role');
    assert.equal((await db.query("select * from public.study_sessions where status='finished'")).rows.length,4);
    assert.equal((await db.query("select * from public.study_intervals")).rows.length,6);
    assert.equal((await db.query("select * from public.study_sessions where id=$1 and status='running'",[active])).rows.length,1);
    await db.exec("update public.classroom_accounts set status='suspended'");
    assert.equal((await call(pc,exchange)).ok,false);
  }finally{await db.close();}
});
