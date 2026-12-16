import { desktopToday } from '@/lib/server/calendar-today';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return desktopToday(request);
}
