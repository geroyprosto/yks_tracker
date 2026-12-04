import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const midnight = '2026-12-04T00:00:00+03:00';

test('task expiration follows local days, priority and completion without losing study history', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to anon,authenticated,service_role;
      insert into auth.users values ('${owner}'),('${other}');`);
    const migrations = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(name, migrations), 'utf8'));
    }
    await db.query('insert into public.owner_allowlist(user_id) values($1)', [owner]);
    await db.query('select private.initialize_owner($1),private.initialize_owner($2)', [owner, other]);
    await db.query("update public.profiles set timezone='America/New_York' where user_id=$1", [other]);
    const ids = new Map<string, string>();
    for (const [title, day, priority, progress] of [
      ['normal-old', '2026-12-03', 'normal', 0],
      ['review-old', '2026-12-03', 'low', 0.5],
      ['high-expired', '2026-12-01', 'high', 0.5],
      ['high-second-day', '2026-12-02', 'high', 0.5],
      ['high-first-day', '2026-12-03', 'high', 0],
      ['today', '2026-12-04', 'normal', 0],
      ['future', '2026-12-05', 'low', 0],
      ['completed', '2026-11-01', 'normal', 1],
    ] as const) {
      const id = randomUUID();
      ids.set(title, id);
      await db.query(`insert into public.tasks(id,user_id,title,plan_date,priority,progress)
        values($1,$2,$3,$4,$5,$6)`, [id, owner, title, day, priority, progress]);
    }
    await db.query(`insert into public.tasks(user_id,title,plan_date,priority)
      values($1,'other-today','2026-12-03','normal')`, [other]);
    const topic = (await db.query<{id: string}>(
      'select id from public.topics where user_id=$1 order by id limit 1', [owner],
    )).rows[0].id;
    const event = randomUUID();
    await db.query('update public.topics set mastery=2 where id=$1', [topic]);
    await db.query(`insert into public.topic_history(id,user_id,topic_id,old_mastery,new_mastery,changed_at)
      values($1,$2,$3,1,2,'2026-11-29T10:00Z')`, [event, owner, topic]);
    const series = (await db.query<{id: string}>(
      'select id from private.topic_review_series where event_id=$1', [event],
    )).rows[0].id;
    await db.query(`update public.tasks set topic_id=$1,study_type='Aralıklı tekrar' where id=$2`,
      [topic, ids.get('review-old')]);
    await db.query(`update private.topic_review_stages set plan_date='2026-12-03',status='created',task_id=$2
      where series_id=$1 and stage=0`, [series, ids.get('review-old')]);
    const session = randomUUID();
    const interval = randomUUID();
    await db.query(`insert into public.study_sessions(id,user_id,title,task_id,status,started_at,active_since)
      values($1,$2,'Recorded study',$3,'running','2026-12-03T10:00Z','2026-12-03T10:00Z')`,
      [session, owner, ids.get('normal-old')]);
    await db.query(`insert into public.study_intervals(id,user_id,session_id,started_at,ended_at)
      values($1,$2,$3,'2026-12-03T10:00Z','2026-12-03T10:20Z')`, [interval, owner, session]);
    await db.query(`update public.study_sessions set status='finished',active_since=null,
      accumulated_seconds=1200,finished_at='2026-12-03T10:20Z' where id=$1`, [session]);
    await db.query("select private.snapshot_day($1,'2026-12-03')", [owner]);
    const snapshot = (await db.query<{snapshot: unknown}>(
      "select snapshot from public.daily_plan_versions where user_id=$1 and plan_date='2026-12-03'", [owner],
    )).rows;
    const generation = (await db.query<{generation: number}>(
      'select generation from private.state_cache_generations where user_id=$1', [owner],
    )).rows[0].generation;

    const expire = async (at = midnight, actor: string | null = owner) => (await db.query<{count: number}>(
      'select private.expire_unfinished_tasks($1,$2) as count', [actor, at],
    )).rows[0].count;
    assert.equal(await expire('2026-12-03T23:59:59+03:00'), 0);
    assert.equal(await expire(), 3);
    assert.equal(await expire(), 0);
    const remaining = (await db.query<{title: string}>(
      'select title from public.tasks where user_id=$1 order by title', [owner],
    )).rows.map(task => task.title);
    assert.deepEqual(remaining, ['completed', 'future', 'high-first-day', 'high-second-day', 'today']);
    const savedSession = (await db.query<{task_id: string | null; accumulated_seconds: number; revision: number}>(
      'select task_id,accumulated_seconds,revision from public.study_sessions where id=$1', [session],
    )).rows[0];
    assert.deepEqual(savedSession, {task_id: null, accumulated_seconds: 1200, revision: 2});
    assert.equal((await db.query('select id from public.study_intervals where id=$1', [interval])).rows.length, 1);
    assert.deepEqual((await db.query<{snapshot: unknown}>(
      "select snapshot from public.daily_plan_versions where user_id=$1 and plan_date='2026-12-03'", [owner],
    )).rows, snapshot);
    assert.ok((await db.query<{generation: number}>(
      'select generation from private.state_cache_generations where user_id=$1', [owner],
    )).rows[0].generation > generation);
    assert.equal((await db.query("select id from public.audit_log where action='task.expire'")).rows.length, 3);
    assert.equal(await expire(midnight, null), 0); // New York is still on December 3.
    assert.equal(await expire('2026-12-04T05:00:00Z', other), 1);
    assert.equal(await expire('2026-12-05T00:00:00+03:00'), 2); // Today's normal + oldest high.
    assert.equal((await db.query('select id from public.tasks where id=$1', [ids.get('completed')])).rows.length, 1);
    await db.query(`select public.topic_review_reconcile($1,'2026-12-05T10:00:00+03:00',null,false,$2)`,
      [owner, randomUUID()]);
    assert.deepEqual((await db.query<{status: string; task_id: string | null}>(
      'select status,task_id from private.topic_review_stages where series_id=$1 and stage=0', [series],
    )).rows[0], {status: 'skipped_past', task_id: null});

    for (const role of ['anon', 'authenticated', 'service_role']) {
      assert.equal((await db.query<{allowed: boolean}>(
        "select has_function_privilege($1,'private.expire_unfinished_tasks(uuid,timestamptz)','execute') as allowed", [role],
      )).rows[0].allowed, false);
    }
  } finally { await db.close(); }
});
