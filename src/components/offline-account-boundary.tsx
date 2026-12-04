import { cookies } from 'next/headers';
import { matchesOfflineOwner, offlineOwnerCookie } from '@/lib/server/offline-owner';
import { OfflineCopyCleanup } from './offline-copy-cleanup';

// Server-rendered pages cannot expire a cookie. Pass the observed marker to
// the browser after a signed-out or restricted classroom page is confirmed.
export async function OfflineAccountBoundary({studentId}: {studentId?: string}) {
  const marker = (await cookies()).get(offlineOwnerCookie)?.value;
  return <OfflineCopyCleanup rejectedOwner={marker && !matchesOfflineOwner(marker, studentId ?? null) ? marker : undefined}/>;
}
