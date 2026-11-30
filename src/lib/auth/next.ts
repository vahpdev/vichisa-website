/**
 * Post-login redirect target. Only same-site absolute paths are accepted:
 * `https://evil`, `//evil`, `/\evil`, encoded control characters and friends all
 * fall back to `/`. The value is re-serialized from a parsed URL so the Location
 * header can never smuggle a second origin or a header break.
 */
const FALLBACK = "/";
const SITE = "https://vichisa.com";

export function safeNext(value: unknown, fallback = FALLBACK): string {
  if (typeof value !== "string") return fallback;
  const candidate = value.trim();
  if (candidate.length === 0 || candidate.length > 2048) return fallback;
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return fallback;
  if (candidate.includes("\\")) return fallback;
  // C0 controls and spaces would allow header or whitespace tricks.
  if (/[\u0000-\u0020\u007f]/.test(candidate)) return fallback;

  try {
    const url = new URL(candidate, SITE);
    if (url.origin !== SITE || url.username || url.password) return fallback;
    if (url.protocol !== "https:") return fallback;
    if (url.pathname === "/login") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
