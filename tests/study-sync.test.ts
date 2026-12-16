import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {exchangeTime,timeRequest} from '../src/lib/server/study-sync';

const start='2026-01-02T13:10:00.000Z',end='2026-01-02T13:35:00.000Z';
const record={id:randomUUID(),kind:'timer',source:'watch',start,end,seconds:1500,intervals:[{start,end}]};
const payload={op:'watch',record};

test('watch accepts full TYT and AYT durations and caps active time at 180 minutes',()=>{
  for(const seconds of [165*60,180*60,180*60+1]){
    const finish=new Date(Date.parse(start)+seconds*1000).toISOString();
    const exam={...record,seconds,end:finish,intervals:[{start,end:finish}]};
    assert.equal(timeRequest.safeParse({op:'watch',record:exam}).success,seconds<=180*60);
  }
});

test('only duration payloads are admitted',()=>{
  for(const r of [{...record,note:'private'},{...record,seconds:1234},{...record,source:'desktop'},
    {...record,intervals:[{start,end},{start,end}]},{...record,intervals:[]},{...record,seconds:0}]){
    assert(!timeRequest.safeParse({op:'watch',record:r}).success);
  }
  assert(timeRequest.safeParse(payload).success);
  assert(timeRequest.safeParse({op:'exchange',since:start,after:null,records:[{...record,source:'desktop'}]}).success);
  assert(!timeRequest.safeParse({op:'push',records:[record]}).success);
});

test('device gateway hashes bearer and returns no private errors',async()=>{
  const secret='e'.repeat(64);
  const request=(headers:Record<string,string>={})=>new Request('https://local.invalid/api/study-sync',{
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret,...headers},
    body:JSON.stringify(payload),
  });
  let called=0;
  const rpc=async(hash:string)=>{
    assert.equal(hash,createHash('sha256').update(secret).digest('hex'));
    called++;return {ok:true,id:record.id};
  };
  assert.equal((await exchangeTime(request({authorization:''}),rpc)).status,401);
  assert.equal((await exchangeTime(request({origin:'https://example.invalid'}),rpc)).status,401);
  assert.equal((await exchangeTime(request(),rpc)).status,200);
  assert.equal(called,1);
  const failed=await exchangeTime(request(),async()=>{throw new Error(secret);});
  assert.equal(failed.status,503);
  assert(!(await failed.text()).includes(secret));
});
