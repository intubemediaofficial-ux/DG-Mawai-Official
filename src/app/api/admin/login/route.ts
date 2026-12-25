import { checkAdmin } from "@/lib/store";
import { setSessionCookie } from "@/lib/auth";
import { forbiddenOrigin, getClientIp, RateLimiter, readJsonLimited, verifySameOrigin } from "@/lib/security";

const ipLimiter = new RateLimiter(8, 10 * 60 * 1000);
const emailLimiter = new RateLimiter(8, 10 * 60 * 1000);

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  const ip = getClientIp(request);
  const ipCheck = ipLimiter.check(ip);
  if (!ipCheck.allowed) {
    return Response.json(
      { error: "Too many attempts. Try again in 10 minutes." },
      { status: 429, headers: { "Retry-After": String(ipCheck.retryAfterSec) } },
    );
  }
  const parsed = await readJsonLimited<{ email?: unknown; password?: unknown }>(request, 4096);
  if (!parsed.ok) return parsed.response;

  const email = typeof parsed.data.email === "string" ? parsed.data.email.trim().toLowerCase() : "";
  const password = typeof parsed.data.password === "string" ? parsed.data.password : "";
  if (email) {
    const emailCheck = emailLimiter.check(email);
    if (!emailCheck.allowed) {
      return Response.json(
        { error: "Too many attempts. Try again in 10 minutes." },
        { status: 429, headers: { "Retry-After": String(emailCheck.retryAfterSec) } },
      );
    }
  }

  const sessionVersion = await checkAdmin(email, password);
  if (!sessionVersion) {
    ipLimiter.recordFailure(ip);
    if (email) emailLimiter.recordFailure(email);
    return Response.json({ error: "Invalid email or password" }, { status: 401 });
  }
  ipLimiter.reset(ip);
  emailLimiter.reset(email);
  await setSessionCookie(email, sessionVersion);
  return Response.json({ ok: true });
}
