import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {emptyState, type AppState, type ExamRecord, type Task, type Topic} from '../src/lib/domain/types';
import {discardUnboundOfflineStudy, enableOfflineStudy, offlineStudyKey, offlineStudySavedAt, pausedOfflineTaskCount, projectOfflineStudy, removeOfflineStudy, storeConfirmedOfflineStudy} from '../src/lib/offline-study';

const owner = 'student-a';
const state: AppState = {
  ...emptyState(true), authenticated: true, offlineOwner: owner, server_now: '2026-12-04T12:00:00Z',
  tasks: [{id:'task-a', revision:3, title:'Problemler', plan_date:'2026-12-04', subject:'Matematik', exam:'TYT', progress:0.5, notes:'özel not'} as Task],
  topics: [{name:'Kümeler', subject:'Matematik', exam:'TYT', mastery:2, notes:'özel konu notu'} as Topic,
    {name:'Eski başlık', subject:'Tarih', exam:'TYT', mastery:0} as Topic],
  exams: [{name:'Deneme 1', exam_date:'2026-12-03', total_net:0, notes:'özel puan notu'} as ExamRecord],
};

test('offline study data mirrors visible YKS fields and preserves zero scores and progress units', () => {
  assert.deepEqual(projectOfflineStudy(state, owner), {
    version:1, owner, savedAt:'2026-12-04T12:00:00.000Z', tasksEnabled:true, timezone:'Europe/Istanbul',
    tasks:[{id:'task-a', revision:3, title:'Problemler', date:'2026-12-04', subject:'TYT · Matematik', progress:0.5}],
    topics:[{name:'Kümeler', subject:'TYT · Matematik', mastery:2}],
    exams:[{name:'Deneme 1', date:'2026-12-03', net:0}],
  });
});

function browser(t: TestContext) {
  const values = new Map<string, string>();
  const cookie = {cookie: ''};
  const names = ['document', 'window', 'localStorage'] as const;
  const originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperties(globalThis, {
    document:{configurable:true, value:cookie},
    window:{configurable:true, value:Object.assign(new EventTarget(), {location:new URL('https://example.test')})},
    localStorage:{configurable:true, value:{
      get length() { return values.size; },
      key:(index: number) => [...values.keys()][index] ?? null,
      getItem:(key: string) => values.get(key) ?? null,
      setItem:(key: string, value: string) => values.set(key, value),
      removeItem:(key: string) => values.delete(key),
    }},
  });
  t.after(() => {
    names.forEach((name, index) => {
      const original = originals[index];
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  });
  return {cookie, values};
}

test('a returning student can detect only their own paused operations before opting back in', async t => {
  const {cookie, values} = browser(t);
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json({ok:true, maxAge:43200}));
  values.set('yksim-offline-task-v1:' + owner + ':entry', 'unread');
  values.set('yksim-offline-task-v1:student-c:entry','unread');
  assert.equal(pausedOfflineTaskCount(null),0);
  assert.equal(pausedOfflineTaskCount('student-b'),0);
  assert.equal(pausedOfflineTaskCount(owner),1);
  assert.equal(verify.mock.callCount(),0);
  cookie.cookie = 'yksim-offline-owner=student-c';
  assert.equal(pausedOfflineTaskCount(owner),0);
  cookie.cookie = '';
  await enableOfflineStudy(state);
  assert.equal(pausedOfflineTaskCount(owner),0);
  assert.equal(verify.mock.callCount(),1);
  assert.equal(await removeOfflineStudy(owner, () => false),false);
  assert.ok(offlineStudySavedAt(owner));
  assert.equal(await removeOfflineStudy(owner, () => true),true);
  assert.equal(pausedOfflineTaskCount(owner),0);
  assert.equal(pausedOfflineTaskCount('student-c'),1);
});

test('copy mutations require device opt-in, a matching verified owner and a current read', async t => {
  const {cookie, values} = browser(t);
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json({ok:true, maxAge:43200}));
  assert.equal(await storeConfirmedOfflineStudy(state), false);
  await assert.rejects(enableOfflineStudy({...state, authenticated:false}));
  await enableOfflineStudy(state);
  assert.equal(offlineStudySavedAt(owner), '2026-12-04T12:00:00.000Z');
  await enableOfflineStudy(state);
  assert.equal(verify.mock.callCount(), 1, 'a matching enabled copy needs no new capability');
  const personal = values.get(offlineStudyKey);
  await storeConfirmedOfflineStudy({...state, server_now:'2026-12-03T12:00:00Z', tasks:[]});
  assert.equal(values.get(offlineStudyKey), personal);
  cookie.cookie = 'yksim-offline-owner=student-b';
  assert.equal(offlineStudySavedAt(owner), null);
  await assert.rejects(enableOfflineStudy(state));
  assert.equal(await removeOfflineStudy(owner), false);
  await discardUnboundOfflineStudy();
  assert.equal(values.has(offlineStudyKey), false);
  await enableOfflineStudy({...state, offlineOwner:'student-b'});
  await discardUnboundOfflineStudy();
  assert.ok(offlineStudySavedAt('student-b'));
  assert.equal(await removeOfflineStudy('student-b'), true);
  assert.equal(await storeConfirmedOfflineStudy({...state, offlineOwner:'student-b'}), false);
  assert.equal(values.has(offlineStudyKey), false);
  values.set(offlineStudyKey, 'corrupt data');
  await discardUnboundOfflineStudy();
  assert.equal(values.has(offlineStudyKey), false);
});

for (const nextOwner of ['', 'student-b']) {
  test('late opt-in response cannot undo ' + (nextOwner ? 'a switch to another student' : 'logout'), async t => {
    const {cookie, values} = browser(t);
    let received!: () => void, answer!: (value: Response) => void;
    const started = new Promise<void>(resolve => {received = resolve;});
    const delayed = new Promise<Response>(resolve => {answer = resolve;});
    t.mock.method(globalThis, 'fetch', () => {received(); return delayed;});
    const enabling = enableOfflineStudy(state);
    await started;
    assert.match(cookie.cookie, /^yksim-offline-owner=pending\.student-a\.[0-9a-f-]{36};/);
    assert.equal(values.has(offlineStudyKey), false);
    const otherMarker = nextOwner ? 'yksim-offline-owner=' + nextOwner : '';
    cookie.cookie = otherMarker;
    if (nextOwner) values.set(offlineStudyKey, JSON.stringify(projectOfflineStudy(state, nextOwner)));
    const before = values.get(offlineStudyKey);
    answer(Response.json({ok:true, maxAge:43200}));
    await assert.rejects(enabling, /Etkin hesap değişti/);
    assert.equal(cookie.cookie, otherMarker);
    assert.equal(values.get(offlineStudyKey), before);
  });
}

test('a rejected opt-in removes only its own pending marker', async t => {
  const {cookie, values} = browser(t);
  t.mock.method(globalThis, 'fetch', async () => new Response('', {status:403}));
  await assert.rejects(enableOfflineStudy(state));
  assert.ok(!cookie.cookie.includes('pending.'));
  assert.equal(values.has(offlineStudyKey), false);
});
