import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { exchangePlan } from '../src/lib/server/plan-sync';

const token = 'b'.repeat(64);
function request(body: object, headers = {}) {
  return new Request('https://example.invalid/api/plan-sync', { method:'POST',
    headers: { 'Content-Type':'application/json', Authorization:'Bearer '+token, ...headers },
    body:JSON.stringify(body) });
}
test('device plan requests reject browser credentials and field injection', async () => {
  const ok = async () => ({ ok:true });
  for (const headers of [{ origin:'https://example.invalid' }, { cookie:'a=b' }, { Authorization:'' }])
    assert.equal((await exchangePlan(request({ op:'open' },headers),ok)).status,401);
  const row = { id:randomUUID(),request:randomUUID(),base:0,task:{title:'Test',plan_date:'2026-12-18'} };
  for (const body of [{ op:'open', user_id:randomUUID() },{op:'save',changes:[{...row,task:{progress:1}}]},
    { op:'save', changes:[{ ...row, task:{...row.task, notes:'private'} }] }])
    assert.equal((await exchangePlan(request(body),ok)).status,400);
  assert.equal((await exchangePlan(request({op:'save',changes:[row]}),ok)).status,200);
  assert.equal((await exchangePlan(request({op:'open'}),async()=>({ok:false}))).status,403);
});
test('only hashed device and one-time code reach the database', async () => {
  const sent: object[]=[];
  const rpc=async (hash:string,body:object)=>{assert.notEqual(hash,token);sent.push(body);return {ok:true}};
  const response=await exchangePlan(request({op:'issue'}),rpc);
  const { code }=await response.json();
  assert.match(code,/^[A-F0-9]{16}$/);
  assert.match(response.headers.get('cache-control')!,/no-store/);
  await exchangePlan(request({op:'pair',code}),rpc);
  assert.deepEqual(sent[1],{...sent[0],op:'pair'});
  assert(!JSON.stringify(sent).includes(code));
});
