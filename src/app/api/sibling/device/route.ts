import {exchangeSibling} from '@/lib/server/sibling';
export const runtime='nodejs';
export async function POST(request:Request){return exchangeSibling(request)}
export async function OPTIONS(request:Request){return exchangeSibling(request)}
