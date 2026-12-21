import assert from 'node:assert/strict';
import {test} from 'node:test';
import {exchangeFamily,manageFamily} from '../src/lib/server/family';

const origin=process.env.APP_ORIGIN?new URL(process.env.APP_ORIGIN).origin:'https://test.invalid';
const token='1'.repeat(64);
const send=(body:object,headers:Record<string,string>={})=>new Request(origin+'/api/family',{
  method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
test('pairing secrets are scoped, one-way and never part of the widget response',async()=>{
  const authorize=async()=> 'owner';
  let hash='';
  const response=await manageFamily(send({op:'issue',slot:'father'},{origin}),async p=>{
    assert.equal(p.p_owner,'owner');assert.equal(p.p_token,null);assert.equal(p.p_slot,'father');
    hash=p.p_code!;return {ok:true};
  },authorize);
  const {code}=await response.json();
  assert.match(code,/^[A-F0-9]{16}$/);assert.match(hash,/^[a-f0-9]{64}$/);
  assert.match(response.headers.get('cache-control')!,/no-store/);
  const link=await exchangeFamily(send({op:'pair',code},{authorization:'Bearer '+token}),async p=>{
    assert.equal(p.p_code,hash);assert.notEqual(p.p_token,token);assert.equal(p.p_owner,null);
    return {ok:true,live:{},devices:{},paid:300,code,token};
  });
  assert.deepEqual(await link.json(),{ok:true,live:{}});
});
test('phones cannot write totals, manage devices, select a user or use browser auth',async()=>{
  let calls=0;
  const never=async()=>{calls++;return {ok:false}};
  const auth={authorization:'Bearer '+token};
  assert.equal((await manageFamily(send({op:'open'}),never)).status,403);
  assert.equal((await exchangeFamily(send({op:'sync'},{...auth,origin}),never)).status,401);
  assert.equal((await exchangeFamily(send({op:'sync'},{cookie:'test'}),never)).status,401);
  for(const body of [{op:'sync',userId:'x'},{op:'paid',paid:10},{op:'issue'},{op:'pair',code:'1234'},{op:'revoke'}]){
    assert.equal((await exchangeFamily(send(body,auth),never)).status,400);
  }
  assert.equal(calls,0);
  assert.equal((await exchangeFamily(send({op:'sync'},auth),never)).status,403);
});
