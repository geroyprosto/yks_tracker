// Android's alternate network path. The same YKSİM device handler authenticates each
// request with its installation credential and (for pairing) a single-use code.
// No database keys, browser cookies, caller-supplied destinations or redirects.
const api='https://yks-tracker-puce.vercel.app/api/sibling/device';
const origin='https://appassets.androidplatform.net';
const limit=24576;
const error=(status:number)=>Response.json({ok:false,reason:'transport'},{status,headers:{'Cache-Control':'no-store'}});

export async function relay(req:Request,send:typeof fetch=fetch){
 const auth=req.headers.get('authorization')||'';
 if(req.method!=='POST'||req.headers.get('origin')!==origin||req.headers.has('cookie')||
    !/^Bearer [a-f0-9]{64}$/.test(auth)||new URL(req.url).search)return error(403);
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json'||!req.body)return error(400);
 if(Number(req.headers.get('content-length'))>limit)return error(413);
 try{
  const reader=req.body.getReader(),bytes=new Uint8Array(limit);
  let n=0;
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   if(n+value.length>limit){await reader.cancel();return error(413)}
   bytes.set(value,n);n+=value.length;
  }
  let body;
  try{body=JSON.parse(new TextDecoder().decode(bytes.subarray(0,n)))}catch{return error(400)}
  if(!['probe','pair','sync','reply','leave','update'].includes(body?.op)||
    (body.op==='pair'&&body.slot!=='android'))return error(400);
  const result=await send(api,{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
   headers:{Origin:origin,Authorization:auth,'Content-Type':'application/json'},body:bytes.slice(0,n)});
  if(!result.headers.get('content-type')?.startsWith('application/json'))return error(502);
  return new Response(result.body,{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}});
 }catch{return error(502)}
}

declare const Deno:{serve:(handler:(req:Request)=>Promise<Response>)=>unknown};
if(typeof Deno!=='undefined')Deno.serve(request=>relay(request));
