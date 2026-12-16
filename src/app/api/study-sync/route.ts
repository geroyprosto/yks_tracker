import {exchangeTime} from '@/lib/server/study-sync';

export const runtime='nodejs';

export async function POST(request:Request){
  return exchangeTime(request);
}
