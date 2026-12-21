import {createHash,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {requireOwnerContext} from './auth';
import {errorResponse,json,readJson,sameOrigin} from './http';

const slot=z.enum(['mother','father']);
const manage=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('open')}),
  z.strictObject({op:z.literal('issue'),slot}),
  z.strictObject({op:z.literal('revoke'),slot}),
  z.strictObject({op:z.literal('paid'),paid:z.int().min(0).max(99999999999)}),
]);
const device=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('pair'),code:z.string().regex(/^[A-F0-9]{16}$/)}),
  z.strictObject({op:z.literal('sync')}),
  z.strictObject({op:z.literal('leave')}),
]);
type Input={p_owner:string|null;p_token:string|null;p_op:string;p_slot:string|null;p_code:string|null;p_paid:number|null};
const digest=(type:string,value:string)=>createHash('sha256').update('family:'+type+':'+value).digest('hex');
const empty={p_owner:null,p_token:null,p_slot:null,p_code:null,p_paid:null};

async function execute(params:Input):Promise<Record<string,unknown>>{
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY?.trim();
  if(!url||!key||process.env.CLASSROOM_DEMO_ENABLED==='true')throw Error('Unavailable');
  const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data,error}=await client.rpc('yks_family_exchange',params);
  if(error||!data)throw Error('Unavailable');
  return data;
}

export async function manageFamily(request:Request,invoke=execute,authorize=async()=>(await requireOwnerContext()).userId){
  try{
    sameOrigin(request);
    const userId=await authorize();
    const parsed=manage.safeParse(await readJson(request,1024));
    if(!parsed.success)return json({ok:false},400);
    const input=parsed.data;
    const code=input.op==='issue'?randomBytes(8).toString('hex').toUpperCase():null;
    const result=await invoke({...empty,p_op:input.op,p_owner:userId,
      p_slot:'slot' in input?input.slot:null,p_code:code?digest('code',code):null,
      p_paid:input.op==='paid'?input.paid:null});
    if(result.ok!==true)return json({ok:false},409);
    return json(code?{...result,code}:result);
  }catch(error){return errorResponse(error)}
}

// A phone holds a random, app-local credential. Browser cookies never grant
// access to this route, even if the owner happens to be signed in.
export async function exchangeFamily(request:Request,invoke=execute){
  const match=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')??'');
  if(!match||request.headers.has('origin')||request.headers.has('cookie')||new URL(request.url).search)
    return json({ok:false},401);
  try{
    const parsed=device.safeParse(await readJson(request,1024));
    if(!parsed.success)return json({ok:false},400);
    const input=parsed.data;
    const result=await invoke({...empty,p_op:input.op,p_token:digest('device',match[1]),
      p_code:input.op==='pair'?digest('code',input.code):null});
    if(result.ok!==true)return json({ok:false},403);
    return json({ok:true,live:result.live,report:result.report});
  }catch(error){return errorResponse(error)}
}
