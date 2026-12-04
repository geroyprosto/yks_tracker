'use client';

import {useEffect, useState} from 'react';
import {loadOfflineTaskEngine} from '@/lib/offline-task-client';
import {offlineStudyKey, offlineStudySavedAt} from '@/lib/offline-study';

export function useOfflineTasks(owner: string | null, onSynced: () => void) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    const update = () => {
      const view = owner && window.yksimOfflineTasks?.view(owner);
      setNotice(!view ? '' : view.failed.length ? `${view.failed.length} görev işlemi için eşitleme uyarısı var.` :
        view.pending ? `${view.pending} görev işlemi bu cihazda eşitlenmeyi bekliyor.` : '');
    };
    const connect = async () => {
      if (!offlineStudySavedAt(owner)) {stop?.(); stop = undefined; update(); return;}
      try {
        const engine = await loadOfflineTaskEngine();
        if (disposed || !offlineStudySavedAt(owner)) return;
        stop ??= engine.start();
        update();
      } catch { /* The action itself reports an unavailable offline shell. */ }
    };
    const synced = (event: Event) => {
      if ((event as CustomEvent).detail?.owner === owner) onSynced();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === offlineStudyKey || event.key === null) void connect();
      if (owner && event.newValue === null && event.key?.startsWith('yksim-offline-task-v1:' + owner + ':') && navigator.onLine) onSynced();
    };
    void connect();
    window.addEventListener('storage', storage);
    window.addEventListener(offlineStudyKey, connect);
    window.addEventListener('yksim-offline-tasks-changed', update);
    window.addEventListener('yksim-offline-tasks-synced', synced);
    return () => {
      disposed = true;
      stop?.();
      window.removeEventListener('storage', storage);
      window.removeEventListener(offlineStudyKey, connect);
      window.removeEventListener('yksim-offline-tasks-changed', update);
      window.removeEventListener('yksim-offline-tasks-synced', synced);
    };
  }, [owner, onSynced]);
  return notice;
}
