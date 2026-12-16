import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {ApiError, errorResponse, json, readJson} from './http';

const instant=z.iso.datetime({offset:true});
const span=z.strictObject({start:instant,end:instant});
const timer=z.strictObject({
  kind:z.literal('timer'),id:z.uuid(),source:z.enum(['watch','desktop']),
  start:instant,end:instant,seconds:z.int().min(1).max(604800),
  intervals:z.array(span).min(1).max(512),
}).refine(r=>{
  const start=Date.parse(r.start), end=Date.parse(r.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>Date.now()+900000)return false;
  let prev=start,ms=0;
  for(const s of r.intervals){
    const a=Date.parse(s.start),b=Date.parse(s.end);
    if(!(a>=prev && b>a && b<=end))return false;
    ms+=b-a;prev=b;
  }
  return Math.abs(ms-1000*r.seconds)<1000*(r.source==='watch'?1:r.intervals.length+1);
});
const manual=z.strictObject({
  kind:z.literal('manual'),id:z.uuid(),source:z.literal('desktop'),
  start:z.iso.date(),end:z.iso.date(),seconds:z.int().min(60).max(86400).multipleOf(60),
  intervals:z.array(span).max(0),
}).refine(r=>r.start===r.end);
const uploads=z.array(z.union([timer,manual])).max(40).refine(rs=>rs.every(r=>r.source==='desktop'));
export const timeRequest=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('check'),cursor:z.int().nonnegative()}),
  z.strictObject({op:z.literal('watch'),record:timer.refine(r=>r.source==='watch'&&r.seconds<=180*60)}),
  z.strictObject({op:z.literal('push'),records:uploads}),
  z.strictObject({op:z.literal('exchange'),since:instant,after:z.uuid().nullable(),records:uploads}),
]);

async function execute(hash:string,body:z.infer<typeof timeRequest>){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY?.trim();
  if(!url||!key||process.env.CLASSROOM_DEMO_ENABLED==='true')throw new Error('not configured');
  const service=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  const {data,error}=await service.rpc('yks_exchange_study_time',{p_hash:hash,p_body:body});
  if(error||!data)throw new Error('exchange unavailable');
  return data;
}

// No cookie or user ID authentication. Separate provisioned device capabilities
// are scoped server-side. Never log credentials, study data or database details.
export async function exchangeTime(request:Request,invoke:typeof execute=execute){
  const auth=/^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization')??'');
  if(!auth||request.headers.has('origin'))return json({ok:false,code:'denied'},401);
  try{
    const body=timeRequest.safeParse(await readJson(request,512*1024));
    if(!body.success)return json({ok:false,code:'invalid'},400);
    const result=await invoke(createHash('sha256').update(auth[1]).digest('hex'),body.data);
    if(result.ok!==true)return json({ok:false,code:'denied'},403);
    return json(result);
  }catch(error){
    if(error instanceof ApiError)return errorResponse(error);
    return json({ok:false,code:'retry'},503);
  }
}
