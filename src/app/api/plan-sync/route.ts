import { exchangePlan } from '@/lib/server/plan-sync';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  return exchangePlan(request);
}
