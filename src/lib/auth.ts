import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import { getSessionVersion } from "./store";

export const SESSION_COOKIE = "dgm_admin";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return s;
}

function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionToken(email: string, version: string) {
  const payload = Buffer.from(JSON.stringify({ email, v: version, exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined, expectedVersion: string) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { email: string; v?: string; exp: number };
    if (data.exp <= Date.now()) return null;
    if (!data.v || data.v !== expectedVersion) return null;
    return data;
  } catch {
    return null;
  }
}

export async function setSessionCookie(email: string) {
  const version = await getSessionVersion();
  (await cookies()).set(SESSION_COOKIE, createSessionToken(email, version), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const version = await getSessionVersion();
  return verifySessionToken(token, version);
}

export function unauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
