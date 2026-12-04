import { authClient } from "@/lib/server/auth";
import { ApiError, errorResponse, json, sameOrigin } from "@/lib/server/http";
import { clearDemoSession, demoEnabled } from '@/lib/server/classroom-demo';
import { endOfflineSession } from '@/lib/server/offline-owner';

export async function POST(request:Request) {
  try {
    sameOrigin(request);
    if (demoEnabled()) {
      await clearDemoSession();
    } else {
      const client = await authClient();
      const {error} = await client.auth.signOut({scope:"local"});
      if (error) throw new ApiError(503,"LOGOUT_FAILED","Çıkış tamamlanamadı. Yeniden deneyin.");
      await endOfflineSession();
    }
    return json({ok:true});
  } catch (error) {
    return errorResponse(error);
  }
}
