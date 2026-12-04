'use client';

import { useEffect } from 'react';
import { discardUnboundOfflineStudy } from '@/lib/offline-study';

export function OfflineCopyCleanup({rejectedOwner}: {rejectedOwner?: string}) {
  useEffect(() => {
    // Only revoke the marker the server actually saw. Another tab may have
    // enabled offline access for a different account while this page loaded.
    if (rejectedOwner && document.cookie.split(';').some(value => value.trim() === 'yksim-offline-owner=' + rejectedOwner)) {
      document.cookie = 'yksim-offline-owner=; Path=/; Max-Age=0; SameSite=Lax';
    }
    discardUnboundOfflineStudy();
  }, [rejectedOwner]);
  return null;
}
