import {createHash,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {requireOwnerContext} from './auth';
import {errorResponse,json,readJson,sameOrigin} from './http';

const slot=z.enum(['android','windows']);
const text=(max:number)=>z.string().trim().min(1).max(max);
const minutes=z.int().min(1).max(1440);
const settings=z.strictObject({me:minutes,kid:minutes,name:text(22),alias:text(22),bonus:z.int().min(0).max(500),
  weekly:z.int().min(1).max(1500),gift:text(58),lock:z.boolean(),enabled:z.boolean()});
const ownerInput=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('open')}),
  z.strictObject({op:z.literal('issue'),slot}),
  z.strictObject({op:z.literal('revoke'),slot}),
  z.strictObject({op:z.literal('settings'),settings}),
  z.strictObject({op:z.literal('task'),id:z.uuid(),title:text(70),day:z.iso.date()}),
  z.strictObject({op:z.literal('remove'),id:z.uuid()}),
  z.strictObject({op:z.literal('note'),note:z.string().trim().max(120)}),
  z.strictObject({op:z.literal('update'),slot})
]);
const epoch=z.int().min(1).max(4102444800);
const build=z.int().min(1).max(99999);
const deviceInput=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('probe')}),
  z.strictObject({op:z.literal('pair'),code:z.string().regex(/^[A-F0-9]{16}$/),slot,build}),
  z.strictObject({op:z.literal('sync'),live:z.boolean(),build,spans:z.array(z.tuple([epoch,epoch])).max(250),
    marks:z.array(z.strictObject({id:z.uuid(),done:z.boolean()})).max(100)}),
  z.strictObject({op:z.literal('reply'),reply:z.enum(['Hadi birlikte çalışalım!','Birazdan başlıyorum.','Harikasın!','20 dakika çalışalım mı?'])}),
  z.strictObject({op:z.literal('leave')}),
  z.strictObject({op:z.literal('update')})
]);
const origins=['https://appassets.androidplatform.net','https://kuromi-akademi.localhost'];
const digest=(kind:string,s:string)=>createHash('sha256').update('sibling:'+kind+':'+s).digest('hex');
type Params={p_owner:string|null;p_token:string|null;p_code:string|null;p_data:Record<string,unknown>};
const releases={android:4,windows:4};
async function execute(params:Params):Promise<Record<string,unknown>>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY?.trim();
 if(!url||!key||process.env.CLASSROOM_DEMO_ENABLED==='true')throw Error('Unavailable');
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data,error}=await db.rpc('yks_sibling_exchange',params);
 if(error||!data)throw Error('Unavailable');
 if(params.p_data.op==='update'&&data.ok){
   const platform=slot.parse(data.slot);
   const name='Kuromi-Akademi.'+(platform==='android'?'apk':'exe');
   const link=await db.storage.from('akademi-releases').createSignedUrl('v'+releases[platform]+'/'+name,300,{download:name});
   if(!link.data)throw Error('Unavailable');
   return {ok:true,url:link.data.signedUrl};
 }
 return {...data,releases};
}

export async function manageSibling(request:Request,invoke=execute,authorize=async()=>(await requireOwnerContext()).userId){
 try{
  sameOrigin(request);
  const actor=await authorize();
  const parsed=ownerInput.safeParse(await readJson(request,2048));
  if(!parsed.success)return json({ok:false},400);
  const code=parsed.data.op==='issue'?randomBytes(8).toString('hex').toUpperCase():null;
  const result=await invoke({p_owner:actor,p_token:null,p_code:code?digest('code',code):null,p_data:parsed.data});
  if(!result.ok)return json({ok:false},409);
  return json(code?{...result,code}:result);
 }catch(e){return errorResponse(e)}
}

function cors(response:Response,origin:string){
 response.headers.set('Access-Control-Allow-Origin',origin);
 response.headers.set('Vary','Origin');
 response.headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');
 response.headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
 response.headers.set('Access-Control-Max-Age','600');
 return response;
}
export async function exchangeSibling(request:Request,invoke=execute){
 const origin=request.headers.get('origin')||'';
 if(!origins.includes(origin)||request.headers.has('cookie')||new URL(request.url).search)return json({ok:false},403);
 if(request.method==='OPTIONS')return cors(new Response(null,{status:204}),origin);
 const credential=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')||'');
 if(!credential)return cors(json({ok:false},401),origin);
 try{
  const parsed=deviceInput.safeParse(await readJson(request,24576));
  if(!parsed.success)return cors(json({ok:false},400),origin);
  if(parsed.data.op==='probe')return cors(json({ok:true,reachable:true}),origin);
  const {code,...body}=parsed.data.op==='pair'?parsed.data:{...parsed.data,code:null};
  const result=await invoke({p_owner:null,p_token:digest('device',credential[1]),p_code:code?digest('code',code):null,p_data:body});
  if(!result.ok)return cors(json({ok:false,reason:body.op==='pair'?'code':'device'},403),origin);
  return cors(json(result),origin);
 }catch(e){return cors(errorResponse(e),origin)}
}
