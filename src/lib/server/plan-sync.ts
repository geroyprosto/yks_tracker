import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { taskFields } from '../domain/commands';
import { ApiError, errorResponse, json, readJson } from './http';

const fields = taskFields.omit({ notes: true });
const change = z.strictObject({
  id: z.uuid(), request: z.uuid(), base: z.int().min(0).max(2147483646),
  task: z.union([fields, z.strictObject({ progress: z.union([z.literal(0), z.literal(1)]) }), z.null()]),
}).refine(c => c.base > 0 || !!c.task && 'title' in c.task);
export const planRequest = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('open') }),
  z.strictObject({ op: z.literal('issue') }),
  z.strictObject({ op: z.literal('revoke') }),
  z.strictObject({ op: z.literal('pair'), code: z.string().regex(/^[A-F0-9]{16}$/) }),
  z.strictObject({ op: z.literal('save'), changes: z.array(change).min(1).max(50) }),
]);

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
async function invoke(hash: string, body: object): Promise<Record<string, unknown>> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key || process.env.CLASSROOM_DEMO_ENABLED === 'true') throw Error('Unavailable');
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.rpc('yks_exchange_plan', { p_hash: hash, p_body: body });
  if (error || !data) throw Error('Unavailable');
  return data;
}

// Paired native processes only. Neither a browser session nor a watch can authorize this route.
export async function exchangePlan(request: Request, rpc = invoke) {
  const auth = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') ?? '');
  if (!auth || request.headers.has('origin') || request.headers.has('cookie') || new URL(request.url).search)
    return json({ ok: false, code: 'denied' }, 401);
  try {
    const parsed = planRequest.safeParse(await readJson(request, 512 * 1024));
    if (!parsed.success) return json({ ok: false, code: 'invalid' }, 400);
    const body = parsed.data;
    const code = body.op === 'issue' ? randomBytes(8).toString('hex').toUpperCase()
      : body.op === 'pair' ? body.code : null;
    const result = await rpc(digest(auth[1]), code ? { op: body.op, codeHash: digest('pair:' + code) } : body);
    if (result.ok !== true) return json({ ok: false, code: 'denied' }, 403);
    return json(body.op === 'issue' ? { ok: true, code } : result);
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error);
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}
