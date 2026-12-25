import { clearSessionCookie } from "@/lib/auth";
import { forbiddenOrigin, verifySameOrigin } from "@/lib/security";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  await clearSessionCookie();
  return Response.json({ ok: true });
}
