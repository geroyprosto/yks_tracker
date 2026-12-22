import {test} from 'node:test';
import assert from 'node:assert/strict';
import {relay} from '../supabase/functions/kuromi-device/index';
import {kuromiVersion,result} from '../src/lib/sibling';
import {exchangeSibling,manageSibling} from '../src/lib/server/sibling';

test('Kuromi versions include the Windows race panel and Android 2.2',()=>{
 assert.equal(kuromiVersion('windows',4),'2.2');
 assert.equal(kuromiVersion('android',4),'2.2');
 assert.equal(kuromiVersion('android',3),'2.1');
 assert.equal(kuromiVersion('android',2),'2.0');
 assert.equal(kuromiVersion('windows',2),'2.0');
 assert.equal(kuromiVersion('windows',null),'—');
});

test('score ranks by target and weights each day by assigned minutes',()=>{
 const a={me:14400,kid:2100,myGoal:360,kidGoal:40,bonus:10,day:'2026-12-21'};
 const b={...a,day:'2026-12-22',me:3600,kid:1200,myGoal:60,kidGoal:20};
 assert.equal(result([a],'Bugün').lead,-1);
 assert.equal(result([a,b],'Bugün').lead,0);
 assert.equal(result([a,b],'Hafta').lead,-1);
 assert.equal(result([a,b],'Ay').kidGoal,60);
 assert.equal(result([a,b,{...b,day:'2026-12-28'}],'Hafta').kidGoal,20);
});

test('only the bundled application with a separate token can sync; settings require an owner',async()=>{
 const origin='https://appassets.androidplatform.net';
 const token='1'.repeat(64);
 function req(data:object,headers:Record<string,string>={}){
  return new Request('https://yks-tracker-puce.vercel.app/api/sibling/device',{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},body:JSON.stringify(data)});
 }
 const sync={op:'sync',live:false,build:2,marks:[],spans:[]};
 const ok=async()=>({ok:true});
 for(const bad of [{op:'issue',slot:'android'},{op:'settings'},{...sync,owner:'fake'},{...sync,spans:[[1,-1]]}]){
  assert.equal((await exchangeSibling(req(bad),ok)).status,400);
 }
 const blocked:Record<string,string>[]=[{cookie:'a=b'},{origin:'https://example.org'}];
 for(const headers of blocked)assert.equal((await exchangeSibling(req(sync,headers),ok)).status,403);
 const code='BA'.repeat(8);
 const r=await exchangeSibling(req({op:'pair',slot:'android',build:2,code}),async p=>{
  assert(!JSON.stringify(p).includes(token)&&!JSON.stringify(p).includes(code));
  assert(!p.p_owner&&p.p_token&&p.p_code);
  return {ok:true};
 });
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
 assert.equal(r.status,200);
 assert.equal((await manageSibling(req({op:'open'}),ok,async()=>'owner')).status,403);
});

test('device probe is independent of pairing and does not read the room',async()=>{
 const req=new Request('https://example.org/api/sibling/device',{method:'POST',body:'{"op":"probe"}',headers:{
  'content-type':'application/json',authorization:'Bearer '+'d'.repeat(64),origin:'https://appassets.androidplatform.net'
 }});
 const r=await exchangeSibling(req,async()=>{throw Error('unexpected DB call')});
 assert.deepEqual(await r.json(),{ok:true,reachable:true});
});

test('the alternate route only forwards bounded Android device calls to the fixed endpoint',async()=>{
 const origin='https://appassets.androidplatform.net',authorization='Bearer '+'e'.repeat(64);
 const req=(body:unknown,more:Record<string,string>={})=>new Request('https://example.org/kuromi-device',{
  method:'POST',headers:{origin,authorization,'content-type':'application/json',...more},body:JSON.stringify(body)
 });
 const pair={op:'pair',code:'0'.repeat(16),slot:'android',build:4};
 let calls=0;
 const server:typeof fetch=async(url,init)=>{
  calls++;
  assert.equal(url,'https://yks-tracker-puce.vercel.app/api/sibling/device');
  assert.equal(init?.redirect,'error');
  assert.equal(new Headers(init?.headers).get('Authorization'),authorization);
  assert.equal(new Headers(init?.headers).get('Cookie'),null);
  return exchangeSibling(new Request(url,init),async p=>({ok:p.p_data.op==='sync'}));
 };
 assert.equal((await relay(req(pair,{origin:'https://example.org'}),server)).status,403);
 assert.equal((await relay(req(pair,{authorization:'invalid'}),server)).status,403);
 assert.equal((await relay(req(pair,{cookie:'a=b'}),server)).status,403);
 assert.equal((await relay(req({op:'issue'}),server)).status,400);
 assert.equal((await relay(req({...pair,slot:'windows'}),server)).status,400);
 assert.equal((await relay(req({...pair,code:'0'.repeat(25000)}),server)).status,413);
 assert.equal(calls,0);
 const denied=await relay(req(pair),server);
 assert.equal(denied.status,403);
 assert.equal((await denied.json()).reason,'code');
 assert.equal((await relay(req({op:'sync',marks:[],spans:[],build:4,live:false}),server)).status,200);
 assert.equal(calls,2);
});
