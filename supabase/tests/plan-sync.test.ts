import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('desktop and phone plan exchange is scoped, idempotent and revision checked',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to anon,authenticated,service_role;`);
    const dir=new URL('../migrations/',import.meta.url);
    for(const name of (await readdir(dir)).filter(x=>x.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(name,dir),'utf8'));
    const owner=randomUUID(), watch='a'.repeat(64), pc='b'.repeat(64);
    await db.query('insert into auth.users(id) values($1)',[owner]);
    await db.query("insert into public.classroom_accounts(id,name,email,role,status) values($1,'Test','test@example.invalid','student','approved')",[owner]);
    await db.query("insert into public.owner_allowlist(user_id) values($1)",[owner]);
    await db.query("insert into private.time_devices values($1,$3,'watch'),($2,$3,'desktop')",[watch,pc,owner]);
    await db.query("insert into public.profiles(user_id) values($1) on conflict do nothing",[owner]);
    const desk='c'.repeat(64), phone='d'.repeat(64),codeHash='e'.repeat(64);
    await db.query("insert into private.plan_links(user_id,desktop_hash) values($1,$2)",[owner,desk]);
    const invoke=async(key:string,body:object)=>(await db.query<{v:{ok:boolean;tasks:Array<{id:string;progress:number;revision:number}>;
        receipts:Array<{revision:number;conflict?:boolean}>;removed:string[]}}>(
      'select public.yks_exchange_plan($1,$2) v',[key,JSON.stringify(body)])).rows[0].v;
    const open={op:'open'}, issue={op:'issue',codeHash},pair={op:'pair',codeHash};
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(invoke(desk,open),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    for(const key of [watch,pc,phone])assert.equal((await invoke(key,open)).ok,false);
    assert((await invoke(desk,issue)).ok);
    assert.equal((await invoke(phone,{op:'pair',codeHash:'0'.repeat(64)})).ok,false);
    assert((await invoke(phone,pair)).ok);
    assert.equal((await invoke('f'.repeat(64),pair)).ok,false);
    assert.equal((await invoke(phone,issue)).ok,false);
    const id=randomUUID();
    const task={id,request:randomUUID(),base:0,task:{title:'İtme',planned_minutes:45,plan_date:
      (await db.query<{d:string}>("select (now() at time zone 'Europe/Istanbul')::date::text d")).rows[0].d}};
    const save={op:'save',changes:[task]};
    for(let i=0;i<2;i++)assert.equal((await invoke(desk,save)).receipts[0].revision,1);
    const first=await invoke(phone,open);
    assert.equal(first.tasks.length,1);
    assert(!JSON.stringify(first).includes(owner));
    assert(!JSON.stringify(first).includes('"notes"'));
    const done={id,request:randomUUID(),base:1,task:{progress:1}};
    assert.equal((await invoke(phone,{op:'save',changes:[done]})).receipts[0].revision,2);
    assert((await invoke(desk,{op:'save',changes:[{...done,request:randomUUID(),task:{progress:0}}]})).receipts[0].conflict);
    assert.equal((await invoke(desk,open)).tasks[0].progress,1);
    const deletion={op:'save',changes:[{id,request:randomUUID(),base:2,task:null}]};
    await assert.rejects(invoke(phone,deletion),/INVALID_CHANGE/);
    assert((await invoke(desk,deletion)).ok);
    assert.deepEqual((await invoke(phone,open)).tasks,[]);
    assert.deepEqual((await invoke(desk,open)).removed,[id]);
    assert((await invoke(phone,{op:'save',changes:[{...done,request:randomUUID(),base:2}]})).receipts[0].conflict);
    await db.exec('reset role');
    const late=randomUUID();
    await db.query("insert into public.tasks(id,user_id,title,plan_date) values($1,$2,'Late',current_date-3)",[late,owner]);
    await db.query("select private.expire_unfinished_tasks($1)",[owner]);
    await db.exec('set role service_role');
    const offline={op:'save',changes:[{...done,id:late,request:randomUUID()}]};
    for(let i=0;i<2;i++)assert.equal((await invoke(phone,offline)).receipts[0].revision,2);
    assert.equal((await invoke(desk,open)).tasks[0].progress,1);
    assert((await invoke(desk,{op:'revoke'})).ok);
    assert.equal((await invoke(phone,open)).ok,false);
    await db.exec('reset role');
    await invoke(desk,issue);
    await db.exec("update private.plan_links set expires_at=now()-interval '1 second'");
    assert.equal((await invoke(phone,pair)).ok,false);
  }finally{await db.close()}
});
