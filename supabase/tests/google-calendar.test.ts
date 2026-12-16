import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('only an opted-in desktop may resolve its active owner for calendar reads', async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  const pc = 'a'.repeat(64), watch = 'b'.repeat(64), calendar = 'c'.repeat(64);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema private; grant usage on schema private to service_role;
      create table private.time_devices(token_hash text primary key, user_id uuid, kind text);
      create table public.classroom_accounts(id uuid primary key, role text, status text);
      create table public.owner_allowlist(user_id uuid primary key);`);
    await db.query("insert into private.time_devices values($1,$3,'desktop'),($2,$3,'watch')",[pc,watch,owner]);
    await db.query("insert into public.classroom_accounts values($1,'student','approved')",[owner]);
    await db.query("insert into public.owner_allowlist values($1)",[owner]);
    await db.exec(await readFile(new URL('../migrations/20261216223738_desktop_today_calendar.sql', import.meta.url), 'utf8'));
    const resolve = async (hash: string) => (await db.query<{id:string|null}>(
      'select public.yks_desktop_calendar_owner($1) as id',[hash])).rows[0].id;
    const enable = (device: string, proof: string) => db.query(
      'update private.time_devices set calendar_read_hash=$1 where token_hash=$2',[proof,device]);
    assert.equal(await resolve(pc),null);
    await assert.rejects(enable(watch,calendar),/desktop_calendar_only/);
    await assert.rejects(enable(pc,pc),/desktop_calendar_only/);
    await enable(pc,calendar);
    for (const role of ['anon','authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(resolve(calendar),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    for (const key of [pc,watch,'d'.repeat(64)]) assert.equal(await resolve(key),null);
    assert.equal(await resolve(calendar),owner);
    await db.exec("reset role; update public.classroom_accounts set status='suspended'; set role service_role");
    assert.equal(await resolve(calendar),null);
    await db.exec("reset role; update public.classroom_accounts set status='approved'; delete from public.owner_allowlist; set role service_role");
    assert.equal(await resolve(calendar),null);
  } finally { await db.close(); }
});

test('Google credential table is unavailable to browser roles and usable only by server role', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      insert into auth.users(id) values('11111111-1111-4111-8111-111111111111');`);
    const sql = await readFile(new URL('../migrations/20260924141529_google_calendar_connection.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.query(`insert into public.google_calendar_connections(user_id, refresh_token_ciphertext)
      values($1, $2)`, ['11111111-1111-4111-8111-111111111111', 'v1.' + 'x'.repeat(50)]);
    await db.exec('set role authenticated');
    await assert.rejects(() => db.query('select * from public.google_calendar_connections'), /permission denied/);
    await db.exec('reset role; set role anon');
    await assert.rejects(() => db.query('select * from public.google_calendar_connections'), /permission denied/);
    await db.exec('reset role; set role service_role');
    const { rows } = await db.query<{ selected_calendar_ids: string[] }>('select selected_calendar_ids from public.google_calendar_connections');
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].selected_calendar_ids, ['primary']);
  } finally { await db.close(); }
});
