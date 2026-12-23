import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('retirement preserves journal archives and other preferences but removes all live and automated access',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
   create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   grant usage on schema public,auth to anon,authenticated;
   grant execute on function auth.uid() to anon,authenticated;`);
  const migrationDir=new URL('../migrations/',import.meta.url);
  const migrationName='20261223120633_retire_journal.sql';
  for(const name of (await readdir(migrationDir)).filter(name=>name.endsWith('.sql')&&name<migrationName).sort())
   await db.exec(await readFile(new URL(name,migrationDir),'utf8'));

  const id='11111111-1111-4111-8111-111111111111';
  await db.query('insert into auth.users(id) values($1)',[id]);
  await db.query('insert into public.owner_allowlist(user_id) values($1)',[id]);
  await db.query('insert into public.profiles(user_id,journal_analysis_enabled) values($1,true)',[id]);
  await db.query("insert into public.journal_entries(user_id,journal_date,original_text) values($1,'2026-09-24','ARCHIVED')",[id]);
  const modules={tasks:true,timer:false,results:true,statistics:false};
  const previous={...modules,journal:true};
  await db.query("insert into public.education_profiles(user_id,education_level,yks_goal,yks_track,modules) values($1,'graduate',true,'sayisal',$2)",[id,previous]);
  await db.query("insert into public.education_drafts(user_id,step,data) values($1,3,$2)",[id,{profile:{modules:previous}}]);
  await db.exec(await readFile(new URL(migrationName,migrationDir),'utf8'));
  assert.deepEqual((await db.query('select original_text from public.journal_entries')).rows,[{original_text:'ARCHIVED'}]);
  assert.deepEqual((await db.query('select modules from public.education_profiles')).rows,[{modules}]);
  assert.deepEqual((await db.query('select data from public.education_drafts')).rows,[{data:{profile:{modules}}}]);
  const rows=await db.query("select proname from pg_proc where proname like 'journal_%'");
  assert.deepEqual(rows.rows,[]);
  const source=await db.query('select public.analysis_source_state($1) as value',[id]);
  assert.doesNotMatch(JSON.stringify(source.rows),/ARCHIVED|journal/);
  const comparison=await db.query('select private.study_comparison_metrics($1) as value',[
    {study:{total_seconds:60},journal_note:'ARCHIVED',diary_observations:['ARCHIVED'],diary_insights:['ARCHIVED']}]);
  assert.deepEqual(comparison.rows,[{value:{study:{total_seconds:60}}}]);
  await db.exec('set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  for(const query of ['public.yks_state()','public.yks_dashboard_state()']){
   const state=await db.query<{value:{journal_entries:unknown[]}}>('select '+query+' value');
   assert.deepEqual(state.rows[0].value.journal_entries,[]);
   assert.doesNotMatch(JSON.stringify(state.rows),/ARCHIVED|journal_analysis_enabled/);
  }
  await assert.rejects(()=>db.query('select * from public.journal_entries'),/permission denied/);
  await assert.rejects(()=>db.query('select * from public.journal_ai_suggestions'),/permission denied/);
 }finally{await db.close();}
});
