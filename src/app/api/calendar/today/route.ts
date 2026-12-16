import { errorResponse, json } from '@/lib/server/http';
import { calendarUserId, getGoogleConfiguration } from '@/lib/server/google-calendar-store';
import { calendarToday } from '@/lib/server/calendar-today';
import { localDate } from '@/lib/ui';
import type { CalendarToday } from '@/lib/google-calendar';

export const dynamic = 'force-dynamic';
export async function GET() {
  const timezone = 'Europe/Istanbul';
  const date = localDate(new Date(), timezone);
  if (!getGoogleConfiguration()) return json({
    connected: false, date, timezone, events: [], refreshedAt: null,
  } satisfies CalendarToday);
  try {
    return json(await calendarToday(await calendarUserId()));
  } catch (error) { return errorResponse(error); }
}
