import assert from "node:assert/strict";
import test from "node:test";
import { desktopStudyInput, getDesktopStudyData } from "../src/lib/server/mcp-desktop-study";

const ownerId = "22222222-2222-4222-8222-222222222222";
const snapshotId = "33333333-3333-4333-8333-333333333333";
const status = {
  source: "yksim_desktop", available: true, section: "status", snapshot_id: snapshotId,
  captured_at: "2026-12-27T16:15:30Z", synced_at: "2026-12-27T16:18:30Z", counts: { study: 1 },
};

function read(data: unknown, params: unknown = {}) {
  const input = desktopStudyInput.parse(params);
  const client = { rpc: async (name: string, args: unknown) => {
    assert.equal(name, "mcp_desktop_study_data");
    assert.deepEqual(args, { p_user_id: ownerId, p_filters: input });
    return { data, error: null };
  }};
  return getDesktopStudyData(client as never, ownerId, input);
}

test("desktop reads use a bounded, owner-scoped RPC without full profile reads", async () => {
  assert.deepEqual(desktopStudyInput.parse({}), { section: "status", limit: 25, offset: 0 });
  assert.deepEqual(await read(status), status);
  const page = { ...status, section: "study", rows: [{ date: "2026-12-21", seconds: 2700 }], total: 1, next_offset: null };
  assert.deepEqual(await read(page, { section: "study", snapshot_id: snapshotId,
    from_date: "2026-12-21", to_date: "2026-12-27", limit: 1 }), page);
});

test("desktop reads restrict date ranges, sections, identity, snapshot and pagination", async () => {
  for (const input of [{ section: "journal" }, { p_user_id: ownerId }, { snapshot_id: "bad" },
    { from_date: "2026-02-29" }, { offset: -1 }, { offset: 2.5 }, { limit: 0 }, { limit: 101 }]) {
    assert.equal(desktopStudyInput.safeParse(input).success, false);
  }
  await assert.rejects(getDesktopStudyData({} as never, ownerId,
    desktopStudyInput.parse({ section: "tasks", from_date: "2026-12-27", to_date: "2026-12-21" })), /Bitiş tarihi/);
});

test("desktop reads fail closed on mismatches and preserve unavailable states", async () => {
  for (const code of ["not_synced", "snapshot_changed"]) {
    const missing = { source: "yksim_desktop", available: false, code };
    assert.deepEqual(await read({ ...missing, rows: ["unexpected"] }), missing);
  }
  assert.deepEqual(await read(status, { snapshot_id: ownerId }),
    { source: "yksim_desktop", available: false, code: "snapshot_changed" });
  await assert.rejects(read({ ...status, source: "web" }), /erişilemedi/);
  await assert.rejects(read({ ...status, rows: ["unexpected"] }), /alınamadı/);
  await assert.rejects(read(status, { section: "exams" }), /alınamadı/);
  await assert.rejects(read({ ...status, code: "denied" }), /erişilemedi/);
  const client = { rpc: async () => ({ error: { message: "private database exception" }, data: null }) };
  await assert.rejects(getDesktopStudyData(client as never, ownerId, desktopStudyInput.parse({})), /erişilemedi/);
});

test("oversized desktop pages preserve the first omitted offset and complete rows", async () => {
  const rows = Array.from({ length: 8 }, (_, id) => ({ id, title: "ğ".repeat(6000) }));
  const result = await read({ ...status, section: "tasks", rows, total: 18, next_offset: null },
    { section: "tasks", offset: 10, snapshot_id: snapshotId });
  assert.ok("rows" in result && Array.isArray(result.rows));
  assert.ok(result.rows.length > 0 && result.rows.length < rows.length);
  assert.equal(result.next_offset, 10 + result.rows.length);
  assert.deepEqual(result.rows, rows.slice(0, result.rows.length));
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 48 * 1024);
});
