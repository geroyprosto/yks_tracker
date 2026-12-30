import {requireAiStudyContext} from '@/lib/server/classroom';
import {createStudyRealtimeGet} from '@/lib/server/study-realtime-route';
import {studyRealtimeRedis} from '@/lib/server/study-realtime';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=10;

// Every short version check rechecks approved student or the original owner.
export const GET=createStudyRealtimeGet({
  authorize:async()=>{
    const {client,userId}=await requireAiStudyContext();
    return {userId,noticeTopic:async()=>{
      const {data,error}=await client.rpc('yks_live_topic');
      if(error)throw error;
      return data;
    }};
  },
  redis:studyRealtimeRedis,
});
