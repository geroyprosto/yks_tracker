import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync('public/offline-tasks.js', 'utf8');
const copyKey = 'yksim-offline-study-v1';
const owner = 'student-a';
const input = {title:'Üslü ifadeler', date:'2026-12-04'};
const row = {id:'remote-task', revision:1, subject:'', progress:0, ...input};
type Row = typeof row;
type Action = {owner:string; request_id:string; type:'create'|'complete'; completed?:boolean; id?:string; expected_revision?:number};
interface Queue {
  create(owner:string, data: typeof input & {details?:object}): Promise<string>;
  complete(owner:string, id:string, expectedRevision?:number): Promise<void>;
  view(owner:string): {pending:number; failed:{requestId:string;retryableConflict:boolean}[]; tasks:Row[]};
  sync(owner?:string):Promise<void>;
  reapply(owner:string, request:string):Promise<void>;
  dismiss(owner:string, request:string):Promise<void>;
  start():() => void;
}
const accepted = (action:Action, task:Row) => Response.json({ok:true, request_id:action.request_id, task});
function device(initial:Row[] = []) {
  const values = new Map<string,string>([[copyKey, JSON.stringify({version:1,owner,tasksEnabled:true,tasks:initial})]]);
  const localStorage = {
    get length() { return values.size; },
    key:(i:number) => [...values.keys()][i] ?? null,
    getItem:(key:string) => values.get(key) ?? null,
    setItem:(key:string, value:string) => values.set(key,value),
    removeItem:(key:string) => values.delete(key),
  };
  const doc = Object.assign(new EventTarget(), {cookie:'yksim-offline-owner=' + owner, visibilityState:'visible'});
  const network = {onLine:false, locks:navigator.locks};
  const requests:Action[] = [];
  let handler = async (action:Action) => accepted(action, {...row, progress:action.completed || action.type === 'complete' ? 1 : 0});
  function tab() {
    const win = Object.assign(new EventTarget(), {yksimOfflineTasks:null as Queue|null});
    runInNewContext(source, {
      window:win, document:doc, navigator:network, crypto, CustomEvent, localStorage, AbortSignal, setTimeout, clearTimeout,
      fetch:async (path:string, options:RequestInit) => {
        assert.equal(path,'/api/offline-tasks');
        const action = JSON.parse(String(options.body));
        requests.push(action);
        return handler(action);
      },
    });
    return {queue:win.yksimOfflineTasks!, window:win};
  }
  return {tab, requests, network, doc, values, respond:(next:typeof handler) => {handler = next;}};
}

test('offline creation and completion survive reopening and commit once across two tabs', async () => {
  const d = device();
  const first = d.tab().queue;
  const id = await first.create(owner, {...input, details:{steps:[{id:'step',title:'Tekrar',completed:false}]}});
  await first.complete(owner,id);
  await first.complete(owner,id);
  const reopened = d.tab().queue;
  assert.equal(reopened.view(owner).pending, 1);
  assert.equal(reopened.view(owner).tasks[0].progress, 1);
  await reopened.sync(owner);
  assert.equal(d.requests.length,0);
  d.network.onLine = true;
  await Promise.all([first.sync(owner), reopened.sync(owner)]);
  assert.equal(d.requests.length,1);
  assert.deepEqual(d.requests[0], {owner, request_id:id, type:'create', ...input,
    details:{steps:[{id:'step',title:'Tekrar',completed:false}]}, completed:true});
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.view(owner).tasks)), [{...row,progress:1}]);
  assert.equal(reopened.view(owner).pending,0);
});

test('transport retry freezes request content, then maps a dependent completion to the generated server ID', async () => {
  const d = device();
  const q = d.tab().queue;
  const localId = await q.create(owner,input);
  d.network.onLine = true;
  d.respond(async () => {throw new TypeError('connection lost after insert');});
  await q.sync(owner);
  d.network.onLine = false;
  await q.complete(owner,localId);
  assert.equal(q.view(owner).pending,2);
  const reopened = d.tab().queue;
  d.network.onLine = true;
  d.respond(async action => accepted(action,{...row, revision:action.type === 'create' ? 4 : 5, progress:action.type === 'complete' ? 1 : 0}));
  await reopened.sync(owner);
  assert.deepEqual(d.requests[1],d.requests[0]);
  assert.equal(d.requests[2].id,row.id);
  assert.equal(d.requests[2].expected_revision,4);
  assert.notEqual(d.requests[2].request_id,d.requests[1].request_id);
  assert.equal(reopened.view(owner).pending,0);
  assert.equal(reopened.view(owner).tasks[0].progress,1);
});

test('a partially done draft retains step progress and sends all task fields without exposing notes in its summary', async () => {
  const d = device(), q = d.tab().queue;
  const details = {
    subject:'Matematik', exam:'TYT', difficulty:'hard', priority:'high', planned_minutes:55, notes:'Yalnızca görevde',
    steps:[{id:crypto.randomUUID(),title:'İlk adım',completed:true}, {id:crypto.randomUUID(),title:'Tekrar',completed:false}],
  };
  const id = await q.create(owner, {...input, details});
  const reopened = d.tab().queue;
  assert.equal(reopened.view(owner).tasks[0].progress, 0.5);
  assert.equal('notes' in reopened.view(owner).tasks[0], false);
  await reopened.complete(owner,id,0);
  d.network.onLine = true;
  await reopened.sync(owner);
  assert.deepEqual(d.requests, [{owner, request_id:id, type:'create', ...input, completed:true, details}]);
  assert.equal(reopened.view(owner).pending,0);
});

test('a button with a stale revision never checks off a newer local copy from another tab', async () => {
  const d = device([{...row,revision:3}]), q = d.tab().queue;
  await assert.rejects(q.complete(owner,row.id,2), /başka bir sekmede/);
  assert.equal(q.view(owner).pending,0);
  assert.equal(q.view(owner).tasks[0].progress,0);
  await q.complete(owner,row.id,3);
  d.network.onLine = true;
  d.respond(async action => accepted(action,{...row,revision:4,progress:1}));
  await q.sync(owner);
  assert.equal(d.requests.length,1);
  assert.equal(d.requests[0].expected_revision,3);
});

test('a damaged or misfiled local operation remains recoverable without blocking healthy tasks', async () => {
  const d = device([row]), q = d.tab().queue;
  const id = await q.create(owner,input);
  const prefix = 'yksim-offline-task-v1:' + owner + ':';
  const malformed = prefix + crypto.randomUUID();
  const other = prefix + crypto.randomUUID();
  const unrelated = JSON.stringify({owner:'student-b',type:'create',title:'Başka bir öğrenciye ait'});
  d.values.set(malformed, '{');
  d.values.set(other, unrelated);
  assert.equal(q.view(owner).failed.length,2);
  assert.equal(q.view(owner).pending,1);
  assert.equal(q.view(owner).tasks.length,2);
  assert.ok(!JSON.stringify(q.view(owner)).includes('Başka bir öğrenciye ait'));
  d.network.onLine = true;
  d.respond(async action => accepted(action,{...row,id:'second-task'}));
  await q.sync(owner);
  assert.equal(d.requests.length,1);
  assert.equal(d.requests[0].request_id,id);
  assert.equal(q.view(owner).pending,0);
  assert.equal(d.values.get(malformed),'{');
  assert.equal(d.values.get(other),unrelated);
  for (const failure of q.view(owner).failed) await q.dismiss(owner,failure.requestId);
  assert.equal(q.view(owner).failed.length,0);
  assert.equal(q.view(owner).tasks.length,2);
});

test('a mismatched or malformed completion receipt leaves both the task and its retry identity intact', async () => {
  const d = device([row]), q = d.tab().queue;
  await q.complete(owner,row.id);
  const snapshot = d.values.get(copyKey);
  d.network.onLine = true;
  for (const patch of [{id:'other-task'}, {date:'2026-02-31'}, {progress:0}, {subject:undefined}]) {
    d.respond(async action => accepted(action,{...row,revision:2,progress:1,...patch} as Row));
    await q.sync(owner);
    assert.equal(q.view(owner).pending,1);
    assert.equal(d.values.get(copyKey),snapshot);
  }
  d.respond(async action => accepted(action,{...row,revision:2,progress:1}));
  await q.sync(owner);
  assert.equal(new Set(d.requests.map(action => action.request_id)).size,1);
  assert.equal(q.view(owner).pending,0);
  assert.equal(q.view(owner).tasks[0].progress,1);
});

test('saved edits from another device require explicit reapplication against their new revision', async () => {
  const d = device([row]);
  const q = d.tab().queue;
  await q.complete(owner,row.id);
  d.network.onLine = true;
  d.respond(async () => Response.json({error:{code:'CONFLICT',message:'Görev değişti.',current:{...row, revision:2, title:'Yeni başlık'}}}, {status:409}));
  await q.sync(owner);
  const failed = q.view(owner);
  assert.equal(failed.pending,0);
  assert.equal(failed.tasks[0].title,'Yeni başlık');
  assert.equal(failed.tasks[0].progress,0);
  assert.equal(failed.failed[0].retryableConflict,true);
  await q.sync(owner);
  assert.equal(d.requests.length,1);
  await q.reapply(owner,failed.failed[0].requestId);
  d.respond(async action => accepted(action,{...row, revision:3, title:'Yeni başlık', progress:1}));
  await q.sync(owner);
  assert.notEqual(d.requests[0].request_id,d.requests[1].request_id);
  assert.equal(d.requests[1].expected_revision,2);
  assert.equal(q.view(owner).failed.length,0);
});

test('late replies cannot replace the next account copy and unbound pending changes resume on the next signed-in launch', async () => {
  const d = device();
  const q = d.tab().queue;
  const localId = await q.create(owner,input);
  d.network.onLine = true;
  let requestStarted!: () => void, finish!: (value:Response) => void;
  const started = new Promise<void>(resolve => {requestStarted = resolve;});
  d.respond(async () => {requestStarted(); return new Promise<Response>(resolve => {finish = resolve;});});
  const inFlight = q.sync(owner);
  await started;
  const previous = d.values.get(copyKey)!;
  d.doc.cookie = 'yksim-offline-owner=student-b';
  const nextCopy = JSON.stringify({version:1, owner:'student-b', tasksEnabled:true, tasks:[]});
  d.values.set(copyKey,nextCopy);
  finish(accepted(d.requests[0],row));
  await inFlight;
  assert.equal(d.values.get(copyKey),nextCopy);
  assert.equal(q.view(owner).tasks.length,0);
  assert.equal(q.view('student-b').pending,0);
  d.doc.cookie = 'yksim-offline-owner=' + owner;
  d.values.set(copyKey,previous);
  const reopened = d.tab();
  assert.equal(reopened.queue.view(owner).pending,1);
  d.respond(async action => accepted(action,row));
  const sent = new Promise<void>(resolve => reopened.window.addEventListener('yksim-offline-tasks-synced', () => resolve(), {once:true}));
  const dispose = reopened.queue.start();
  try {
    await sent;
    assert.equal(d.requests[1].request_id,localId);
    assert.equal(reopened.queue.view(owner).pending,0);
  } finally {dispose();}
});

test('dismissing a failed create clears its unsent completion; a stale read-only copy cannot enqueue', async () => {
  const d = device(), q = d.tab().queue;
  const id = await q.create(owner,input);
  d.network.onLine = true;
  d.respond(async () => new Response('',{status:503}));
  await q.sync(owner);
  d.network.onLine = false;
  await q.complete(owner,id);
  d.network.onLine = true;
  d.respond(async () => Response.json({error:{message:'Geçersiz görev.'}},{status:400}));
  await q.sync(owner);
  assert.equal(q.view(owner).failed[0].requestId,id);
  await q.dismiss(owner,id);
  assert.equal(q.view(owner).pending,0);
  assert.equal(q.view(owner).tasks.length,0);
  d.values.set(copyKey,JSON.stringify({version:1,owner,tasks:[]}));
  await assert.rejects(q.create(owner,input), /güncelle/);
});

for (const status of [401,403]) {
  test('authentication pause on ' + status + ' preserves pending work until its owner enables a fresh copy', async () => {
    const d = device();
    const q = d.tab().queue;
    const id = await q.create(owner,input);
    d.network.onLine = true;
    d.respond(async () => status === 401 ? new Response('',{status}) :
      Response.json({error:{code:'ACCOUNT_CHANGED'}},{status}));
    await q.sync(owner);
    assert.equal(d.values.has(copyKey),false);
    assert.equal(q.view(owner).failed.length,0);
    assert.equal([...d.values.keys()].length,1);
    await q.sync(owner);
    assert.equal(d.requests.length,1);
    d.doc.cookie = 'yksim-offline-owner=' + owner;
    d.values.set(copyKey, JSON.stringify({version:1,owner,savedAt:'later',tasksEnabled:true,tasks:[]}));
    assert.equal(q.view(owner).pending,1);
    const reopened = d.tab();
    const synced = new Promise<void>(resolve => reopened.window.addEventListener('yksim-offline-tasks-synced',() => resolve(),{once:true}));
    d.respond(async action => accepted(action,row));
    const stop = reopened.queue.start();
    try {
      await synced;
      assert.deepEqual(d.requests[0],d.requests[1]);
      assert.equal(d.requests[1].request_id,id);
      assert.equal(q.view(owner).pending,0);
    } finally {stop();}
  });
}

test('a delayed auth rejection cannot revoke another student or a newly prepared copy', async () => {
  for (const currentOwner of ['student-b',owner]) {
    const d = device(), q = d.tab().queue;
    await q.create(owner,input);
    d.network.onLine = true;
    let begin!: () => void, answer!: (reply:Response) => void;
    const begun = new Promise<void>(resolve => {begin = resolve;});
    d.respond(async () => {begin(); return new Promise<Response>(resolve => {answer = resolve;});});
    const pass = q.sync(owner);
    await begun;
    const marker = 'yksim-offline-owner=' + currentOwner;
    const copy = JSON.stringify({version:1,owner:currentOwner,savedAt:'renewed',tasksEnabled:true,tasks:[]});
    d.doc.cookie = marker;
    d.values.set(copyKey,copy);
    answer(new Response('',{status:401}));
    await pass;
    assert.equal(d.doc.cookie,marker);
    assert.equal(d.values.get(copyKey),copy);
  }
});
