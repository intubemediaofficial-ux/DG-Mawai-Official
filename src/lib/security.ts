import "server-only";
import type { SiteContent } from "./siteContent";

export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return "local";
}

type Bucket = { count: number; resetAt: number };

export class RateLimiter {
  private map = new Map<string, Bucket>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;

  constructor(max: number, windowMs: number, maxEntries = 5000) {
    this.max = max;
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
  }

  private prune(now: number) {
    if (this.map.size < this.maxEntries) return;
    for (const [k, v] of this.map) {
      if (v.resetAt <= now) this.map.delete(k);
    }
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  check(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const b = this.map.get(key);
    if (!b || b.resetAt <= now) return { allowed: true, retryAfterSec: 0 };
    if (b.count >= this.max) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  hit(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    this.prune(now);
    const b = this.map.get(key);
    if (!b || b.resetAt <= now) {
      this.map.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (b.count >= this.max) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
    }
    b.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key: string) {
    const now = Date.now();
    this.prune(now);
    const b = this.map.get(key);
    const next = b && b.resetAt > now ? b.count + 1 : 1;
    this.map.set(key, { count: next, resetAt: now + this.windowMs });
  }

  reset(key: string) {
    this.map.delete(key);
  }
}

export function verifySameOrigin(request: Request): boolean {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (!host) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") return false;
  return true;
}

export function forbiddenOrigin() {
  return Response.json({ error: "Invalid request origin" }, { status: 403 });
}

export async function readJsonLimited<T = Record<string, unknown>>(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const cl = Number(request.headers.get("content-length") || 0);
  if (cl > maxBytes) {
    return { ok: false, response: Response.json({ error: "Payload too large" }, { status: 413 }) };
  }
  let text = "";
  if (request.body) {
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, response: Response.json({ error: "Payload too large" }, { status: 413 }) };
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } catch {
      return { ok: false, response: Response.json({ error: "Invalid request body" }, { status: 400 }) };
    }
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, response: Response.json({ error: "Invalid JSON" }, { status: 400 }) };
  }
}

export function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ext: ".png", mime: "image/png" };
  }
  const head6 = buf.subarray(0, 6).toString("ascii");
  if (head6 === "GIF87a" || head6 === "GIF89a") {
    return { ext: ".gif", mime: "image/gif" };
  }
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: ".webp", mime: "image/webp" };
  }
  return null;
}

export function cleanUrl(value: unknown, allowRelative = false): string {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (!v) return "";
  if (allowRelative && v.startsWith("/") && !v.startsWith("//")) return v;
  try {
    const parsed = new URL(v);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return v;
  } catch {
    return "";
  }
  return "";
}

export function sanitizeSiteContent(body: SiteContent): SiteContent {
  return {
    ...body,
    about: body.about
      ? { ...body.about, image: cleanUrl(body.about.image, true) }
      : body.about,
    photos: Array.isArray(body.photos)
      ? body.photos.map((p) => ({ ...p, src: cleanUrl(p.src, true) }))
      : [],
    songs: Array.isArray(body.songs)
      ? body.songs.map((s) => ({
          ...s,
          youtube: cleanUrl(s.youtube, false) || undefined,
          spotify: cleanUrl(s.spotify, false) || undefined,
          apple: cleanUrl(s.apple, false) || undefined,
        }))
      : [],
    releases: Array.isArray(body.releases)
      ? body.releases.map((r) => ({
          ...r,
          youtube: cleanUrl(r.youtube, false) || undefined,
          spotify: cleanUrl(r.spotify, false) || undefined,
          apple: cleanUrl(r.apple, false) || undefined,
        }))
      : [],
    videos: Array.isArray(body.videos)
      ? body.videos.map((v) => ({
          ...v,
          image: cleanUrl(v.image, true),
          url: cleanUrl(v.url, false),
        }))
      : [],
    events: Array.isArray(body.events)
      ? body.events.map((e) => ({
          ...e,
          ticketUrl: cleanUrl(e.ticketUrl, false) || undefined,
          image: cleanUrl(e.image, true) || undefined,
        }))
      : [],
    socials: body.socials
      ? {
          instagram: cleanUrl(body.socials.instagram, false),
          facebook: cleanUrl(body.socials.facebook, false),
          youtube: cleanUrl(body.socials.youtube, false),
          spotify: cleanUrl(body.socials.spotify, false),
          appleMusic: cleanUrl(body.socials.appleMusic, false),
          jiosaavn: cleanUrl(body.socials.jiosaavn, false),
        }
      : body.socials,
  };
}
