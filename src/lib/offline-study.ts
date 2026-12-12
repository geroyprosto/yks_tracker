import type {AppState} from './domain/types';
import {offlineTaskProjection} from './offline-task-projection';
import {offlineJobKeys} from './offline-task-client';
import {isRetainedTask} from './task-lifetime';
import {isExcludedTytSubject} from './topic-visibility';
import {localDate} from './ui';

export const offlineStudyKey = 'yksim-offline-study-v1';
const ownerCookie = 'yksim-offline-owner=';
const shellCache = 'yksim-shell-v5';

function deviceOwner() {
  return document.cookie.split(';').map(part => part.trim())
    .find(part => part.startsWith(ownerCookie))?.slice(ownerCookie.length);
}

function setDeviceOwner(value: string, seconds: number) {
  document.cookie = ownerCookie + value + '; Path=/; SameSite=Lax; Max-Age=' + seconds +
    (window.location.protocol === 'https:' ? '; Secure' : '');
}

function storedCopy() {
  const raw = localStorage.getItem(offlineStudyKey);
  if (!raw) return null;
  try {
    const copy = JSON.parse(raw);
    if (copy?.version === 1 && typeof copy.owner === 'string' && copy.owner &&
        typeof copy.savedAt === 'string' && Number.isFinite(Date.parse(copy.savedAt)) &&
        Array.isArray(copy.tasks) && Array.isArray(copy.topics) && Array.isArray(copy.exams)) {
      return copy as {owner: string; savedAt: string};
    }
  } catch { /* An interrupted or obsolete copy cannot be used. */ }
  return null;
}

export function offlineStudySavedAt(owner?: string | null) {
  try {
    if (!owner || owner !== deviceOwner()) return null;
    const copy = storedCopy();
    return copy?.owner === owner ? copy.savedAt : null;
  } catch { return null; }
}

// A session may expire between a local edit and its upload. Only the verified
// student may see a reminder, and opting back in must precede any upload.
export function pausedOfflineTaskCount(owner: string | null) {
  try {
    if (!owner) return 0;
    const marker = deviceOwner();
    if (marker && marker !== owner) return 0;
    const count = offlineJobKeys(owner).length;
    return count && marker && storedCopy()?.owner === owner ? 0 : count;
  } catch { return 0; }
}

export async function discardUnboundOfflineStudy() {
  try {
    if (!localStorage.getItem(offlineStudyKey)) return;
    await withCopyLock(() => {
      if (localStorage.getItem(offlineStudyKey) !== null && storedCopy()?.owner !== (deviceOwner() || null)) {
        localStorage.removeItem(offlineStudyKey);
        window.dispatchEvent(new Event(offlineStudyKey));
      }
    });
  } catch { /* Some browser modes disable site storage. */ }
}

export function projectOfflineStudy(state: AppState, owner: string) {
  const savedAt = new Date(state.server_now).toISOString();
  const today = localDate(Date.parse(savedAt), state.settings?.timezone);
  const education = state.education;
  const profile = education?.profile;
  const yks = profile?.yks_goal ?? true;
  const tasksEnabled = profile?.modules.tasks !== false;
  return {
    version: 1, owner, savedAt, tasksEnabled, timezone: state.settings?.timezone ?? 'Europe/Istanbul',
    tasks: (tasksEnabled ? state.tasks : []).filter(task => isRetainedTask(task, today)).map(offlineTaskProjection(education)),
    topics: (yks ? state.topics : []).filter(topic => topic.exam !== 'TYT' || !isExcludedTytSubject(topic.subject))
      .map(topic => ({name: topic.name, subject: [topic.exam, topic.subject].filter(Boolean).join(' · '), mastery: topic.mastery})),
    exams: (yks && profile?.modules.results !== false ? state.exams : [])
      .map(exam => ({name: exam.name, date: exam.exam_date, net: exam.total_net})),
  };
}

async function withCopyLock<T>(action: () => T): Promise<T> {
  if (!navigator.locks) return action();
  return await navigator.locks.request(offlineStudyKey, async () => action());
}

// Recheck the binding and the opt-in inside the lock, including for late replies from other tabs.
export async function storeConfirmedOfflineStudy(state: AppState): Promise<boolean> {
  try {
    if (!localStorage.getItem(offlineStudyKey)) return false;
    return await withCopyLock(() => {
      const owner = state.offlineOwner;
      if (!state.configured || !state.authenticated || !owner || owner !== deviceOwner()) return false;
      const previous = offlineStudySavedAt(owner);
      if (!previous) return false;
      if (Date.parse(previous) >= Date.parse(state.server_now)) return true;
      localStorage.setItem(offlineStudyKey, JSON.stringify(projectOfflineStudy(state, owner)));
      window.dispatchEvent(new Event(offlineStudyKey));
      return true;
    });
  } catch { return false; }
}

export async function enableOfflineStudy(state: AppState) {
  const owner = state.offlineOwner;
  const changed = 'Etkin hesap değişti. Sayfayı yenileyip yeniden dene.';
  const storageError = 'Kopya kaydedilemedi. Tarayıcının site verisi ayarlarını kontrol et.';
  if (!state.configured || !state.authenticated || !owner) throw new Error(changed);
  const pending = 'pending.' + owner + '.' + crypto.randomUUID();
  try {
    const alreadyEnabled = await withCopyLock(() => {
      const marker = deviceOwner();
      if (marker && marker !== owner) throw new Error(changed);
      if (offlineStudySavedAt(owner)) return true;
      setDeviceOwner(pending, 60);
      if (deviceOwner() !== pending) throw new Error(storageError);
      return false;
    });
    if (alreadyEnabled) return;

    const response = await fetch('/api/offline-access', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({owner}),
      signal:AbortSignal.timeout(15000),
    }).catch(() => {throw new Error('Sunucuya ulaşılamadı. Bağlantını kontrol edip yeniden dene.');});
    if (!response.ok) throw new Error('Bu hesap için çevrimdışı erişim etkinleştirilemedi. Sayfayı yenileyip yeniden dene.');
    const reply = await response.json();
    if (reply?.ok !== true || !Number.isSafeInteger(reply.maxAge) || reply.maxAge <= 0) throw new Error(changed);
    await withCopyLock(() => {
      // Logout or another sign-in can revoke this attempt at any time during the HTTP request.
      if (deviceOwner() !== pending) throw new Error(changed);
      try {
        localStorage.setItem(offlineStudyKey, JSON.stringify(projectOfflineStudy(state, owner)));
      } catch { throw new Error(storageError); }
      try {
        if (deviceOwner() !== pending) throw new Error(changed);
        setDeviceOwner(owner, reply.maxAge);
        if (deviceOwner() !== owner) throw new Error(storageError);
      } catch (error) {
        localStorage.removeItem(offlineStudyKey);
        throw error;
      }
      window.dispatchEvent(new Event(offlineStudyKey));
    });
  } finally {
    await withCopyLock(() => {
      if (deviceOwner() === pending) setDeviceOwner('', 0);
    });
  }
}

export async function removeOfflineStudy(owner: string, confirmPending?: () => boolean): Promise<boolean> {
  try {
    return await withCopyLock(() => {
      if (owner !== deviceOwner()) return false;
      const jobs = offlineJobKeys(owner);
      if (jobs.length && !confirmPending?.()) return false;
      for (const key of jobs) localStorage.removeItem(key);
      localStorage.removeItem(offlineStudyKey);
      setDeviceOwner('', 0);
      window.dispatchEvent(new Event(offlineStudyKey));
      return true;
    });
  } catch { return false; }
}

async function cachedShellIsControlled() {
  const controller = navigator.serviceWorker.controller;
  if (!controller) return false;
  const assets = await Promise.all(['/offline.html', '/offline-tasks.js'].map(path => caches.match(path, {cacheName: shellCache})));
  if (!assets.every(Boolean)) return false;
  return new Promise<boolean>(resolve => {
    const {port1, port2} = new MessageChannel();
    const finish = (ready: boolean) => {clearTimeout(timeout); port1.close(); resolve(ready);};
    const timeout = setTimeout(() => finish(false), 500);
    port1.onmessage = event => finish(event.data === shellCache);
    try { controller.postMessage('yksim-offline-ready-v1', [port2]); }
    catch { port2.close(); finish(false); }
  });
}

export async function offlineShellReady(waitForUpdate = false) {
  try {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
    if (await cachedShellIsControlled()) return true;
    if (!waitForUpdate) return false;
    const registration = await navigator.serviceWorker.getRegistration();
    navigator.serviceWorker.controller?.postMessage('yksim-offline-restore-v1');
    if (registration && !registration.installing) void registration.update().catch(() => {});
    // A returning phone may still be controlled by the previous worker while the update installs.
    const until = Date.now() + 10_000;
    while (Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 250));
      if (await cachedShellIsControlled()) return true;
    }
  } catch { /* Storage access may be denied or the worker may have been replaced. */ }
  return false;
}
