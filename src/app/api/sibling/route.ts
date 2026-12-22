import {manageSibling} from '@/lib/server/sibling';
export const runtime='nodejs';
export async function POST(request:Request){return manageSibling(request)}
