import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { desktopToday } from '../src/lib/server/calendar-today';
import { ApiError } from '../src/lib/server/http';

const token = 'b'.repeat(64);
const request = (headers = {}, query = '') => new Request('https://app.example.com/api/calendar/desktop/today' + query, {
  headers: { authorization: 'Bearer ' + token, ...headers },
});

test('desktop calendar is restricted to the paired owner and never uses session cookies or caller parameters', async () => {
  const denied = async () => { throw Error('unexpected read'); };
  for (const invalid of [request({authorization:''}),request({authorization:'Bearer invalid'}),
    request({origin:'https://app.example.com'}),request({cookie:'test=1'}),request({},'?date=2030-01-01')]) {
    assert.equal((await desktopToday(invalid, denied, denied)).status, 401);
  }
  assert.equal((await desktopToday(request(), async () => null, denied)).status, 403);
  const response = await desktopToday(request(), async hash => {
    assert.equal(hash, createHash('sha256').update(token).digest('hex'));
    return 'paired-owner';
  }, async user => {
    assert.equal(user, 'paired-owner');
    return {
      connected: true, date: '2026-12-17', timezone: 'Europe/Istanbul', refreshedAt: '2026-12-17T08:00:00Z',
      events: [{id:'private-id', calendarId:'private@example.invalid', calendarName:'private name',
        htmlLink:'https://calendar.google.com/private', title:'Deneme', color:'#123456', allDay:true,
        start:'2026-12-17',end:'2026-12-18',continuesFromPreviousDay:false,continuesIntoNextDay:false}],
    };
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control')!, /no-store/);
  const body = await response.json();
  assert.equal(body.events[0].title, 'Deneme');
  assert.equal(body.events[0].color, '#123456');
  assert.doesNotMatch(JSON.stringify(body), /private|paired-owner/);
});

test('desktop calendar distinguishes revoked permission from temporary provider errors', async () => {
  const owner = async () => 'owner';
  const offline = await desktopToday(request(), owner, async () => { throw Error(token); });
  assert.equal(offline.status, 503);
  assert.deepEqual(await offline.json(), {code:'unavailable'});
  const revoked = await desktopToday(request(), owner, async () => {
    throw new ApiError(409,'CALENDAR_RECONNECT_REQUIRED',token);
  });
  assert.equal(revoked.status,409);
  assert.deepEqual(await revoked.json(), {code:'reconnect'});
});
