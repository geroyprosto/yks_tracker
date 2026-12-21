import {manageFamily} from '@/lib/server/family';

export const runtime='nodejs';
export async function POST(request:Request){return manageFamily(request)}
