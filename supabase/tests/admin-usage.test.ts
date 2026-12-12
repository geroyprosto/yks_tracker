import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {before, after, test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const [admin, student, returning, previous, owner, suspended, teacher, blocked] =
  Array.from({length:8}, () => randomUUID());
let db:PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;`);
  const dir = new URL('../migrations/',import.meta.url);
  for (const name of (await readdir(dir)).filter(name=>name.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(name,dir),'utf8'));
  for (const id of [admin,student,returning,previous,owner,suspended,teacher,blocked]) {
    const role = id===admin || id===blocked ? 'admin' : id===teacher ? 'teacher' : 'student';
    await db.query('insert into auth.users values ($1,$2,now())',[id,id+'@example.test']);
    await db.query('insert into public.classroom_accounts(id,name,email,role,status) values($1,$2,$3,$4,$5)',
      [id,'Synthetic account',id+'@example.test',role,id===blocked || id===suspended ? 'suspended' : 'approved']);
  }
  await db.query('insert into public.owner_allowlist(user_id) values($1)', [owner]);
});

after(async () => {await db?.close()});

async function asUser(id:string, client='') {
  await db.exec('reset role; set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.client_id',$2,false)", [id,client]);
}
const sql = 'select public.classroom_usage_summary($1,$2) as v';
type Report = {students:number; active:number; previous:number; returning:number; repeat:number; frequent:number;
  days:{date:string; active:number;actions:number;timerSeconds:number;manualSeconds:number}[]; lastActionDay:string|null; timerSeconds:number; manualSeconds:number;
  features:{feature:string;students:number;actions:number}[]};
async function report(days=7, include=false) {
  return (await db.query<{v:Report}>(sql,[days,include])).rows[0].v;
}

test('only approved, non-OAuth administrators can read either usage function',async()=>{
  for (const id of [owner,student,suspended,teacher,blocked,'']) {
    await asUser(id);
    await assert.rejects(()=>report(),/ADMIN_REQUIRED/);
    await assert.rejects(()=>db.query('select private.classroom_usage_summary(30,false)'),/ADMIN_REQUIRED/);
  }
  await asUser(admin,'non-browser');
  await assert.rejects(()=>report(),/ADMIN_REQUIRED/);
  for(const role of ['anon','service_role']) {
    await db.exec('reset role; set role '+role);
    await assert.rejects(()=>report(),/permission denied/);
  }
  await asUser(admin);
  await assert.rejects(()=>report(91),/INVALID_INPUT/);
  await assert.rejects(()=>db.query(sql,[null,null]),/INVALID_INPUT/);
  const empty=await report(90);
  assert.equal(empty.lastActionDay,null);
  assert.deepEqual(empty.features,[]);
  assert.equal(empty.students,3);
  assert.equal(empty.days.length,90);
  assert.equal(empty.active,0);
  assert.equal(empty.returning,0);
  assert.ok(empty.days.every(d=>d.active===0 && d.actions===0));
});

test('receipts count people once, filter OAuth writes and compare adjacent local calendar periods',async()=>{
  await db.exec('reset role');
  const receipt=async(id:string, type:string, ago:number, table='public.command_receipts')=>{
    const request=randomUUID();
    await db.query(`insert into ${table}(user_id,request_id,command_type,payload,result,created_at)
      values($1,$2,$3,'{"private":"never return me"}','{}',
        (((now() at time zone 'Europe/Istanbul')::date - $4::int)::timestamp at time zone 'Europe/Istanbul'))`,
      [id,request,type,ago]);
    return request;
  };
  for(const id of [suspended,teacher,blocked,admin,owner]) await receipt(id,'timer.start',0);
  await receipt(previous,'task.update',13);
  await receipt(student,'task.create',0);
  await receipt(student,'task.update',0);
  await receipt(returning,'timer.start',7);
  await receipt(returning,'task.update',6);
  await receipt(returning,'course.create',1,'private.education_receipts');
  await receipt(returning,'result.save',1,'private.medicine_receipts');
  await receipt(previous,'draft.save',0,'private.education_receipts');
  const mcp=await receipt(owner,'exam.create',0);
  await db.query(`insert into public.audit_log(user_id,entity,action,source,new_value)
    values ($1,'exam','create','mcp',jsonb_build_object('request_id',$2::text))`,[owner,mcp]);
  await asUser(admin);
  const week=await report();
  assert.deepEqual([week.students,week.active,week.previous,week.returning,week.repeat,week.frequent],[3,2,2,1,1,0]);
  assert.equal(week.days[0].active,1);
  assert.equal(week.days[6].actions,2);
  assert.equal(week.days[6].active,1);
  assert.equal(week.lastActionDay,week.days[6].date);
  assert.deepEqual(week.features[0],{feature:'tasks',students:2,actions:3});
  assert.equal(week.features.length,3);
  const all=await report(7,true);
  assert.equal(all.students,4);
  assert.equal(all.active,3);
  assert.equal(all.features.some(f=>f.feature==='exams'),false);
  assert.doesNotMatch(JSON.stringify(all),/never return me|Synthetic|@example|[a-f0-9]{8}-[a-f0-9]{4}-/);
  assert.equal((await report(30)).active,3);
});

test('finished intervals clip at Istanbul midnight with no paused time, manual entries use their own dates',async()=>{
  await db.exec('reset role');
  const id=randomUUID();
  const {rows:[{boundary}]}=await db.query<{boundary:Date}>(`select (((now() at time zone 'Europe/Istanbul')::date-6)::timestamp at time zone 'Europe/Istanbul') boundary`);
  await db.query(`insert into public.study_sessions(id,user_id,status,started_at,accumulated_seconds)
      values($1,$2,'paused',$3::timestamptz-interval '30 min',3600)`,[id,student,boundary]);
  await db.query(`insert into public.study_intervals(user_id,session_id,started_at,ended_at)
    values($1,$2,$3::timestamptz-interval '30 min',$3::timestamptz+interval '20 min'),
          ($1,$2,$3::timestamptz+interval '1 hour',$3::timestamptz+interval '70 min')`,[student,id,boundary]);
  await db.query("update public.study_sessions set status='finished',finished_at=$2::timestamptz+interval '70 min' where id=$1",[id,boundary]);
  await db.query(`insert into public.manual_study_entries(user_id,study_date,subject,duration_seconds)
        values($1,(now() at time zone 'Europe/Istanbul')::date,'Private text',600),
              ($1,(now() at time zone 'Europe/Istanbul')::date-7,'Private text',1200)`,[student]);
  await asUser(admin);
  const week=await report();
  assert.equal(week.timerSeconds,1800);
  assert.equal(week.manualSeconds,600);
  const month=await report(30);
  assert.equal(month.timerSeconds,3600);
  assert.equal(month.manualSeconds,1800);
  assert.equal(month.days.at(-8)?.timerSeconds,1800);
  assert.equal(month.days.at(-7)?.timerSeconds,1800);
  assert.equal(month.days.at(-8)?.manualSeconds,1200);
  assert.equal(week.days.at(-1)?.manualSeconds,600);
  assert.equal(week.days.reduce((sum,d)=>sum+d.timerSeconds,0),week.timerSeconds);
  assert.doesNotMatch(JSON.stringify(month),/Private text/);
});
