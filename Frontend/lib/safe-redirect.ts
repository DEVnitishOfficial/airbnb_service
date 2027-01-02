/**
 * A same-site path to go to after signing in, or "/". Anything that could
 * leave the site ("https://…", "//evil.example", "/\\evil.example") is refused,
 * so a crafted ?next= link can't send a fresh session to another site.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(next)) return "/";
  return next;
}
