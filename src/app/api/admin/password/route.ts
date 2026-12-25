import { getSession, setSessionCookie, unauthorized } from "@/lib/auth";
import { checkAdmin, setAdminPassword } from "@/lib/store";
import { forbiddenOrigin, getClientIp, RateLimiter, readJsonLimited, verifySameOrigin } from "@/lib/security";

const limiter = new RateLimiter(5, 10 * 60 * 1000);

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  const session = await getSession();
  if (!session) return unauthorized();
  const ip = getClientIp(request);
  const check = limiter.check(ip);
  if (!check.allowed) {
    return Response.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(check.retryAfterSec) } },
    );
  }
  const parsed = await readJsonLimited<{ current?: unknown; next?: unknown }>(request, 4096);
  if (!parsed.ok) return parsed.response;
  const current = typeof parsed.data.current === "string" ? parsed.data.current : "";
  const next = typeof parsed.data.next === "string" ? parsed.data.next : "";
  if (!(await checkAdmin(session.email, current))) {
    limiter.recordFailure(ip);
    return Response.json({ error: "Current password is wrong" }, { status: 400 });
  }
  if (next.length < 8 || next.length > 128) {
    return Response.json({ error: "New password must be 8 to 128 characters" }, { status: 400 });
  }
  limiter.reset(ip);
  const newVersion = await setAdminPassword(next);
  await setSessionCookie(session.email, newVersion);
  return Response.json({ ok: true });
}
