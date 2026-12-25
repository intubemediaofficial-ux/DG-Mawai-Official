import { getSession, unauthorized } from "@/lib/auth";
import { listEnquiries, updateEnquiry, type EnquiryStatus } from "@/lib/store";
import { forbiddenOrigin, readJsonLimited, verifySameOrigin } from "@/lib/security";

const STATUSES: EnquiryStatus[] = ["new", "contacted", "confirmed", "closed"];

export async function GET() {
  if (!(await getSession())) return unauthorized();
  return Response.json(await listEnquiries());
}

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  if (!(await getSession())) return unauthorized();
  const parsed = await readJsonLimited<{ id?: unknown; status?: EnquiryStatus; note?: unknown }>(request, 8192);
  if (!parsed.ok) return parsed.response;
  const { id, status, note } = parsed.data;
  if (typeof id !== "string" || !id) return Response.json({ error: "Missing id" }, { status: 400 });
  const patch: { status?: EnquiryStatus; note?: string } = {};
  if (status && STATUSES.includes(status)) patch.status = status;
  if (typeof note === "string") patch.note = note.slice(0, 2000);
  const updated = await updateEnquiry(id, patch);
  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(updated);
}
