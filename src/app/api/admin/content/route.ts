import { revalidatePath } from "next/cache";
import { getSession, unauthorized } from "@/lib/auth";
import { getContent, saveContent } from "@/lib/store";
import type { SiteContent } from "@/lib/siteContent";
import { forbiddenOrigin, readJsonLimited, sanitizeSiteContent, verifySameOrigin } from "@/lib/security";

export async function GET() {
  if (!(await getSession())) return unauthorized();
  return Response.json(await getContent());
}

export async function PUT(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  if (!(await getSession())) return unauthorized();
  const parsed = await readJsonLimited<SiteContent | null>(request, 1024 * 1024);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  if (!body || typeof body !== "object" || !body.hero || !Array.isArray(body.photos)) {
    return Response.json({ error: "Invalid content" }, { status: 400 });
  }
  await saveContent(sanitizeSiteContent(body));
  revalidatePath("/", "layout");
  return Response.json({ ok: true });
}
