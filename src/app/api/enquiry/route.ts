import { addEnquiry } from "@/lib/store";
import { forbiddenOrigin, getClientIp, RateLimiter, readJsonLimited, verifySameOrigin } from "@/lib/security";

const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const limiter = new RateLimiter(5, 10 * 60 * 1000);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  const ip = getClientIp(request);
  const rate = limiter.hit(ip);
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many requests. Please try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }
  const parsed = await readJsonLimited<Record<string, unknown>>(request, 16 * 1024);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  if (clean(body.website)) return Response.json({ ok: true });
  const type = body.type === "ticket" || body.type === "contact" ? body.type : "booking";
  const name = clean(body.name, 120);
  const phone = clean(body.phone, 30);
  const email = clean(body.email, 160);
  if (!name || !phone) return Response.json({ error: "Name and phone are required" }, { status: 400 });
  if (phone.replace(/\D/g, "").length < 7) {
    return Response.json({ error: "Please enter a valid phone number" }, { status: 400 });
  }
  if (email && !EMAIL_RE.test(email)) {
    return Response.json({ error: "Please enter a valid email address" }, { status: 400 });
  }
  const rawTickets = Math.floor(Number(body.tickets) || 0);
  const tickets = type === "ticket" ? Math.max(1, Math.min(50, rawTickets || 1)) : 0;
  const enquiry = await addEnquiry({
    type,
    name,
    phone,
    email,
    city: clean(body.city, 120),
    eventType: clean(body.eventType, 120),
    eventDate: clean(body.eventDate, 40),
    eventTitle: clean(body.eventTitle, 200),
    ticketType: clean(body.ticketType, 120),
    tickets,
    message: clean(body.message, 2000),
  });
  return Response.json({ ok: true, id: enquiry.id });
}
