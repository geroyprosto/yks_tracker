import { createHash } from 'node:crypto';
import type { CalendarToday } from '../google-calendar';
import { localDate } from '../ui';
import { listGoogleCalendars, listTodayEvents, refreshCalendarAccess } from './google-calendar';
import { desktopCalendarOwner, getCalendarConnection, markCalendarSuccess } from './google-calendar-store';
import { ApiError, json } from './http';

// Both clients use the account's current selection and the same Istanbul day.
export async function calendarToday(userId: string): Promise<CalendarToday> {
  const timezone = 'Europe/Istanbul';
  const date = localDate(new Date(), timezone);
  const connection = await getCalendarConnection(userId);
  if (!connection) return { connected: false, date, timezone, events: [], refreshedAt: null };
  const token = await refreshCalendarAccess(connection);
  const calendars = await listGoogleCalendars(token);
  const events = await listTodayEvents(token, calendars, connection.selected_calendar_ids, date, timezone);
  const refreshedAt = new Date().toISOString();
  await markCalendarSuccess(userId);
  return { connected: true, date, timezone, events, refreshedAt };
}

export async function desktopToday(request: Request, ownerFor = desktopCalendarOwner, load = calendarToday) {
  const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') ?? '');
  if (!bearer || request.headers.has('origin') || request.headers.has('cookie') || new URL(request.url).search) {
    return json({ code: 'denied' }, 401);
  }
  try {
    const owner = await ownerFor(createHash('sha256').update(bearer[1]).digest('hex'));
    if (!owner) return json({ code: 'denied' }, 403);
    const { connected, date, timezone, refreshedAt, events } = await load(owner);
    // Never forward calendar IDs (which can be email addresses), URLs or raw provider data.
    return json({
      connected, date, timezone, refreshedAt,
      events: events.map(({ title, start, end, allDay, color, continuesFromPreviousDay, continuesIntoNextDay }) =>
        ({ title, start, end, allDay, color, continuesFromPreviousDay, continuesIntoNextDay })),
    });
  } catch (error) {
    if (error instanceof ApiError && ['CALENDAR_RECONNECT_REQUIRED', 'CALENDAR_TOKEN_ERROR'].includes(error.code))
      return json({ code: 'reconnect' }, 409);
    return json({ code: 'unavailable' }, 503);
  }
}
