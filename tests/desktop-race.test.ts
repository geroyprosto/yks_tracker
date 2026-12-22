import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {desktopRace} from '../src/lib/server/desktop-race';

const token='e'.repeat(64);
const request=(headers={},query='')=>new Request('https://app.example.com/api/sibling/desktop'+query,{
  headers:{authorization:'Bearer '+token,...headers},
});
test('desktop race accepts only a device bearer without browser session or user selectors',async()=>{
  let calls=0;
  const missing=async()=>{calls++;return null};
  for(const req of [request({authorization:''}), request({authorization:'Bearer invalid'}),
    request({cookie:'foo=bar'}),request({origin:'https://app.example.com'}),request({},'?user=other')])
    assert.equal((await desktopRace(req,missing)).status,401);
  assert.equal(calls,0);
  assert.equal((await desktopRace(request(),missing)).status,403);
  assert.equal((await desktopRace(request(),async()=>{throw Error('network')})).status,503);
  assert.equal((await desktopRace(request(),async()=>({enabled:true,days:[]}))).status,503);
});
test('desktop response is a private scoreboard without pairing or family management data',async()=>{
  const row={day:'2026-12-22',me:650,kid:1200,myGoal:360,kidGoal:40};
  const board={enabled:true,name:'Test',asOf:'2026-12-22T19:29:45.123456+00:00',days:[row],myLive:false,kidLive:true};
  const res=await desktopRace(request(),async hash=>{
    assert.equal(hash,createHash('sha256').update(token).digest('hex'));
    return {...board,days:[{...row,bonus:10}],devices:{},note:'hidden',tasks:[],code:'private'};
  });
  assert.equal(res.status,200);
  assert.match(res.headers.get('Cache-Control')!,/no-store/);
  assert.deepEqual(await res.json(),board);
  const hidden=await desktopRace(request(),async()=>({...board,enabled:false}));
  assert.deepEqual(await hidden.json(),{enabled:false});
});
