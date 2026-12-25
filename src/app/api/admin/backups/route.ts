import { revalidatePath } from "next/cache";
import { getSession, unauthorized } from "@/lib/auth";
import { listBackups, restoreBackup } from "@/lib/store";
import { forbiddenOrigin, readJsonLimited, verifySameOrigin } from "@/lib/security";

export async function GET() {
  if (!(await getSession())) return unauthorized();
  return Response.json(await listBackups());
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  if (!(await getSession())) return unauthorized();
  const parsed = await readJsonLimited<{ name?: unknown }>(request, 4096);
  if (!parsed.ok) return parsed.response;
  const name = typeof parsed.data.name === "string" ? parsed.data.name : "";
  if (!name || !(await restoreBackup(name))) return Response.json({ error: "Backup not found" }, { status: 404 });
  revalidatePath("/", "layout");
  return Response.json({ ok: true });
}
