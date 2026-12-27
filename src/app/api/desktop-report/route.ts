import { receiveDesktopReport } from "@/lib/server/desktop-report";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return receiveDesktopReport(request);
}
