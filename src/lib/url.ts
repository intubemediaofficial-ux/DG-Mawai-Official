export function safeHref(url: string | undefined): string {
  if (!url) return "";
  const v = url.trim();
  if (!v) return "";
  if (v.startsWith("/") && !v.startsWith("//")) return v;
  if (/^https?:\/\//i.test(v)) return v;
  return "";
}
