import { cookies } from 'next/headers';

// This readable marker binds a local copy. It never grants access to an API.
export const offlineOwnerCookie = 'yksim-offline-owner';

export function isPendingOfflineOwner(marker: string | undefined, owner: string) {
  const prefix = 'pending.' + owner + '.';
  return marker?.startsWith(prefix) && /^[a-f0-9-]{36}$/i.test(marker.slice(prefix.length));
}

export function matchesOfflineOwner(marker: string, owner: string | null) {
  return owner !== null && (marker === owner || isPendingOfflineOwner(marker, owner));
}

export async function discardOtherOfflineOwner(verifiedOwner: string | null) {
  const jar = await cookies();
  const marker = jar.get(offlineOwnerCookie);
  if (marker && !matchesOfflineOwner(marker.value, verifiedOwner)) jar.delete(offlineOwnerCookie);
}

export async function endOfflineSession() {
  // A different tab may begin enabling a copy after this request was sent.
  // Expire the marker in the response even if it was absent on the request.
  (await cookies()).delete(offlineOwnerCookie);
}
