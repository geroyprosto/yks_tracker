import {desktopRace} from '@/lib/server/desktop-race';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return desktopRace(request);
}
