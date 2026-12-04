import { ClassroomWorkspace } from '@/components/classroom/workspace';
import { OfflineAccountBoundary } from '@/components/offline-account-boundary';
import { getConfiguration } from '@/lib/server/auth';
import { classroomContext } from '@/lib/server/classroom';
import { demoUserId } from '@/lib/server/classroom-demo';
import { ApiError } from '@/lib/server/http';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function ClassroomPage() {
  let studentId: string | undefined;
  try {
    if (!getConfiguration() && !await demoUserId()) redirect('/');
    const {account, user} = await classroomContext({readOnly:true});
    if (account?.role === 'student' && account.status === 'approved') studentId = user.id;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/');
    throw error;
  }
  return <><OfflineAccountBoundary studentId={studentId}/><ClassroomWorkspace /></>;
}
