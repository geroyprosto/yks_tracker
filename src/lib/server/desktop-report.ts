import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { z } from "zod";
import { ApiError, errorResponse, json, readJson } from "./http";

const unzip = promisify(gunzip);
const id = z.uuid();
const date = z.iso.date();
const text = z.string().max(512);
const subject = text.nullable();
const exam = z.enum(["TYT", "AYT"]).nullable();
const mastery = z.int().min(0).max(4);
const count = z.int().nonnegative();
const common = { id, date };
const envelope = z.strictObject({
  version: z.literal(1), snapshot_id: id, captured_at: z.iso.datetime({offset:true}),
  payload: z.string().min(8).max(4000000)
});

// Keep this projection in lockstep with desk/desktop-report.cjs. No free-form
// metadata, notes, student IDs, personal profile or attachments are accepted.
export const desktopProjection = z.strictObject({
  study: z.array(z.strictObject({
    ...common, kind: z.enum(["timer", "manual"]), seconds: z.int().positive().max(86400),
    source: z.enum(["local","watch","web","previous"]), exam, subject,
    study_type: subject, task_id: id.nullable(), topic_id: id.nullable()
  })),
  tasks: z.array(z.strictObject({
    ...common, title: text, exam, subject, topic_id: id.nullable(),
    priority: z.enum(["high","normal","low"]).nullable(), study_type: subject,
    planned_minutes: count.max(1440).nullable(), progress: z.number().min(0).max(1).nullable(),
    expired: z.boolean(), revision: count.nullable(),
    steps: z.array(z.strictObject({title: text, completed: z.boolean().nullable()})).max(100)
  })),
  topics: z.array(z.strictObject({
    id, exam, subject, name: text, parent_id: id.nullable(), mastery,
    review_requested: z.boolean(), revision: count
  })),
  topic_history: z.array(z.strictObject({
    ...common, topic_id: id, old_mastery: mastery.nullable(), new_mastery: mastery,
    changed_at: z.iso.datetime({offset:true})
  })),
  practice: z.array(z.strictObject({
    ...common, exam, subject, question_count: count, test_count: count
  })),
  exams: z.array(z.strictObject({
    ...common, format_code: z.enum(["TYT","AYT_SAYISAL","BRANCH"]), name: text,
    publisher: text.nullable(), duration_minutes: count.nullable(), total_net: z.number().nullable(),
    score: z.number().nullable(), rank: count.nullable(),
    results: z.array(z.strictObject({
      section_key: text, correct: count.nullable(), wrong: count.nullable(),
      blank: count.nullable(), net: z.number().nullable()
    })).max(100)
  })),
  days: z.array(z.strictObject({...common,kind:z.enum(["rest","zero"])}))
});
type Snapshot = Omit<z.infer<typeof envelope>,"payload"> & { data:z.infer<typeof desktopProjection> };
type Receipt = {ok:boolean; snapshot_id?:string; synced_at?:string; code?:string};
type Invoke = (hash:string, body:Snapshot|{check:true})=>Promise<Receipt>;

const execute:Invoke = async (hash,body) => {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY?.trim();
  if(!url || !key || process.env.CLASSROOM_DEMO_ENABLED==="true")throw Error("not configured");
  const {createClient}=await import("@supabase/supabase-js");
  const client=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  const {data,error}=await client.rpc("yks_upload_desktop_report",{p_hash:hash,p_body:body});
  if(error || !data)throw Error("upload unavailable");
  return data;
};

// Match the existing study-sync desktop capability. The DB derives the owner
// from that registered device, rejecting browser, watch and unregistered clients.
export async function receiveDesktopReport(request:Request, invoke:Invoke=execute){
  const match=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization")??"");
  if(!match || request.headers.has("origin"))return json({ok:false,code:"denied"},401);
  const hash=createHash("sha256").update(match[1]).digest("hex");
  const invalid=()=>json({ok:false,code:"invalid"},400);
  try{
    if((await invoke(hash,{check:true})).ok!==true)return json({ok:false,code:"denied"},403);
    const parsed=envelope.safeParse(await readJson(request,4010000));
    if(!parsed.success)return invalid();
    const {payload,...header}=parsed.data;
    let obj:unknown;
    try{
      const bytes=await unzip(Buffer.from(payload,"base64"),{maxOutputLength:14*1024*1024});
      obj=JSON.parse(bytes.toString("utf8"));
    } catch { return invalid(); }
    const projection=desktopProjection.safeParse(obj);
    if(!projection.success)return invalid();
    const receipt=await invoke(hash,{...header,data:projection.data});
    if(receipt.ok!==true){
      if(receipt.code==="stale")return json({ok:false,code:"stale"},409);
      return json({ok:false,code:"denied"},403);
    }
    if(receipt.snapshot_id!==header.snapshot_id||!receipt.synced_at)throw Error("invalid receipt");
    return json({ok:true,snapshot_id:receipt.snapshot_id,synced_at:receipt.synced_at});
  }catch(e){
    if(e instanceof ApiError)return errorResponse(e);
    return json({ok:false,code:"retry"},503);
  }
}
