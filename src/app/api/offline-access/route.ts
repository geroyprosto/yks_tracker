import { cookies } from 'next/headers';
import { z } from 'zod';
import { classroomContext } from '@/lib/server/classroom';
import { ApiError, errorResponse, json, readJson, sameOrigin } from '@/lib/server/http';
import { isPendingOfflineOwner, offlineOwnerCookie } from '@/lib/server/offline-owner';

const input = z.object({owner: z.uuid()}).strict();

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const requested = input.safeParse(await readJson(request, 256));
    if (!requested.success) throw new ApiError(400, 'INVALID_INPUT', 'Hesap bilgisi geçersiz.');
    const {account, user, demo} = await classroomContext();
    const pending = (await cookies()).get(offlineOwnerCookie)?.value;
    if (account?.role !== 'student' || account.status !== 'approved' ||
        requested.data.owner !== user.id || !isPendingOfflineOwner(pending, user.id)) {
      throw new ApiError(403, 'ACCOUNT_CHANGED', 'Etkin hesap değişti. Sayfayı yenileyip tekrar dene.');
    }
    // The browser can complete this particular attempt only if its pending
    // marker survived. A late response must never restore a logged-out cookie.
    return json({ok: true, maxAge: demo ? 12 * 60 * 60 : 365 * 24 * 60 * 60});
  } catch (error) {
    return errorResponse(error);
  }
}
