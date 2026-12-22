import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {json} from './http';

const seconds = z.int().min(0).max(86400);
const goal = z.int().min(1).max(1440);
// Keep the response limited to the two lanes even if the scoring RPC gains fields.
const board = z.discriminatedUnion('enabled', [
  z.object({enabled:z.literal(false)}),
  z.object({
    enabled:z.literal(true), name:z.string().min(1).max(22),
    asOf:z.iso.datetime({offset:true}), myLive:z.boolean(), kidLive:z.boolean(),
    days:z.array(z.object({
      day:z.iso.date(), me:seconds, kid:seconds, myGoal:goal, kidGoal:goal,
    })).min(1).max(62),
  }),
]);

async function readBoard(hash:string):Promise<unknown> {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SECRET_KEY?.trim();
  if(!url||!key||process.env.CLASSROOM_DEMO_ENABLED==='true')throw Error('unavailable');
  const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  const {data,error}=await db.rpc('yks_desktop_race',{p_hash:hash});
  if(error)throw Error('unavailable');
  return data;
}

export async function desktopRace(request:Request, load=readBoard) {
  const auth=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')??'');
  if(!auth||request.headers.has('origin')||request.headers.has('cookie')||new URL(request.url).search)
    return json({code:'denied'},401);
  try {
    const data=await load(createHash('sha256').update(auth[1]).digest('hex'));
    if(data===null)return json({code:'denied'},403);
    return json(board.parse(data));
  } catch {
    return json({code:'unavailable'},503);
  }
}
