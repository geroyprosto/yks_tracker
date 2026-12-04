import {cookies} from 'next/headers';
import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import {taskFields} from '@/lib/domain/commands';
import {offlineTaskProjection, type OfflineTaskSummary} from '@/lib/offline-task-projection';
import {classroomContext} from '@/lib/server/classroom';
import {ApiError, errorResponse, json, readJson, sameOrigin} from '@/lib/server/http';
import {offlineOwnerCookie} from '@/lib/server/offline-owner';
import {executeStudentCommand, getState} from '@/lib/server/service';

const envelope = {owner: z.uuid(), request_id: z.uuid()};
const intentSchema = z.discriminatedUnion('type', [
  z.object({...envelope, type: z.literal('create'), title: taskFields.shape.title, date: taskFields.shape.plan_date,
    details: taskFields.omit({title: true, plan_date: true, progress: true}).optional(), completed: z.literal(true).optional()}).strict(),
  z.object({...envelope, type: z.literal('complete'), id: z.uuid(), expected_revision: z.number().int().positive()}).strict(),
]);

async function readTask(client: SupabaseClient, owner: string, id: string) {
  const state = await getState(client, owner);
  const task = state.tasks.find(row => row.id === id);
  if (!task) throw new ApiError(404, 'NOT_FOUND', 'Bu görev silinmiş veya süresi dolmuş.');
  return {task, summary: offlineTaskProjection(state.education)(task)};
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const parsed = intentSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, 'INVALID_INPUT', 'Görev bilgilerini kontrol et.');
    const intent = parsed.data;
    const {account, client, user} = await classroomContext();
    if (account?.role !== 'student' || account.status !== 'approved' ||
        user.id !== intent.owner || (await cookies()).get(offlineOwnerCookie)?.value !== user.id) {
      throw new ApiError(403, 'ACCOUNT_CHANGED', 'Bu görevleri eşitlemek için kaydın ait olduğu öğrenci hesabını aç.');
    }
    const success = (summary: OfflineTaskSummary) =>
      json({ok: true, request_id: intent.request_id, task: summary});
    const options = {verifiedUserId: user.id};
    if (intent.type === 'create') {
      const payload = {...intent.details, title: intent.title, plan_date: intent.date};
      const receipt = await executeStudentCommand(client, {
        request_id: intent.request_id, type: 'task.create',
        payload: intent.completed ? {...payload, progress: 1,
          ...(payload.steps && {steps: payload.steps.map(step => ({...step, completed: true}))})} : payload,
      }, options);
      return success((await readTask(client, user.id, receipt.id)).summary);
    }

    const current = await readTask(client, user.id, intent.id);
    const conflict = (summary: typeof current.summary) => json({ok: false, error: {
      code: 'CONFLICT', message: 'Görev başka bir yerde değişti. Güncel görevi kontrol edip yeniden tamamlayabilirsin.', current: summary,
    }}, 409);
    if (current.task.progress === 1) return success(current.summary);
    if (current.task.revision !== intent.expected_revision) return conflict(current.summary);
    try {
      // Normal task completion checks every substep. The revision protects
      // their contents if someone edits the task between this read and write.
      await executeStudentCommand(client, {request_id: intent.request_id, type: 'task.update', payload: {
        id: intent.id, expected_revision: intent.expected_revision, progress: 1,
        steps: current.task.steps.map(step => ({...step, completed: true})),
      }}, options);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'CONFLICT') throw error;
      const latest = await readTask(client, user.id, intent.id);
      return latest.task.progress === 1 ? success(latest.summary) : conflict(latest.summary);
    }
    return success((await readTask(client, user.id, intent.id)).summary);
  } catch (error) {
    return errorResponse(error);
  }
}
