import {exchangeFamily} from '@/lib/server/family';

export const runtime='nodejs';
export async function POST(request:Request){return exchangeFamily(request)}
