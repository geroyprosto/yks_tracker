import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {gzipSync} from "node:zlib";
import {receiveDesktopReport} from "../src/lib/server/desktop-report";

const token=randomBytes(32).toString("hex");
const snapshot_id=randomUUID();
const captured_at=new Date().toISOString();
const empty={study:[],tasks:[],exams:[],topics:[],topic_history:[],practice:[],days:[]};
const pack=(value:unknown)=>({version:1,snapshot_id,captured_at,payload:gzipSync(JSON.stringify(value)).toString("base64")});
function request(data:unknown,extra:Record<string,string>={}){
  return new Request("https://example.invalid/api/desktop-report",{
    method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token,...extra},
    body:JSON.stringify(data)
  });
}
test("desktop capability is required before decompressing any data",async()=>{
  let calls=0;
  for(const headers of [{authorization:""},{origin:"https://example.invalid"},{}]){
    const r=await receiveDesktopReport(request(pack(empty),headers as Record<string,string>),async(_,b)=>{
      calls++; assert.deepEqual(b,{check:true}); return {ok:false};
    });
    assert.ok([401,403].includes(r.status));
  }
  assert.equal(calls,1);
});
test("reject extra fields, missing collections, malformed archives and nested notes",async()=>{
  const bad=[{...pack(empty),user_id:randomUUID()},{...pack(empty),payload:"not-gzip"},
    pack({...empty,notes:"private"}),pack({...empty,topics:undefined}),
    pack({...empty,days:[{id:randomUUID(),date:"2026-12-21",kind:"rest",notes:"no"}]})];
  for(const body of bad){
    const r=await receiveDesktopReport(request(body),async(_,v)=>{
      assert.deepEqual(v,{check:true}); return {ok:true};
    });
    assert.equal(r.status,400);
    assert.doesNotMatch(await r.text(),/private|notes/);
  }
});
test("archive is validated and acknowledged without returning the study payload",async()=>{
  const data={...empty,days:[{id:randomUUID(),date:"2026-12-21",kind:"rest"}]};
  const r=await receiveDesktopReport(request(pack(data)),async(hash,body)=>{
    assert.notEqual(hash,token);
    if("check" in body)return {ok:true};
    assert.deepEqual(body.data,data);
    return {ok:true,snapshot_id,synced_at:captured_at};
  });
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{ok:true,snapshot_id,synced_at:captured_at});
  assert.match(r.headers.get("cache-control")??"",/no-store/);
});
test("stale snapshots cannot replace newer data",async()=>{
  const r=await receiveDesktopReport(request(pack(empty)),async(_,b)=>
    "check" in b?{ok:true}:{ok:false,code:"stale"});
  assert.equal(r.status,409);
});
