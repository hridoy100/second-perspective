const encoder = new TextEncoder();
const code = Deno.env.get("STUDY_ACCESS_CODE");
const serverKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const key = code && serverKey
  ? crypto.subtle.importKey("raw", encoder.encode(serverKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
  : null;

export const accessConfigured = Boolean(key);

export async function matchesAccessCode(input: unknown) {
  if (!key || typeof input !== "string" || input.length > 256) return false;
  const signingKey = await key;
  const signature = await crypto.subtle.sign("HMAC", signingKey, encoder.encode(code));
  return crypto.subtle.verify("HMAC", signingKey, signature, encoder.encode(input));
}

// Rotating either secret invalidates outstanding sessions.
function payload(id: string, expires: string) {
  return encoder.encode(JSON.stringify(["study-session-v1", id, expires, code]));
}

export async function issueSession(id: string) {
  if (!key) throw new Error("Study access is unavailable.");
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const bytes = await crypto.subtle.sign("HMAC", await key, payload(id, String(expiresAt)));
  return { token: expiresAt + "." + btoa(String.fromCharCode(...new Uint8Array(bytes))), expiresAt };
}

export async function hasSession(req: Request, id: unknown) {
  if (!key || typeof id !== "string" || id.length !== 36) return false;
  const token = req.headers.get("x-study-session") ?? "";
  const match = /^(\d{13})\.([A-Za-z0-9+/]{43}=)$/.exec(token);
  if (!match || Number(match[1]) <= Date.now()) return false;
  const signature = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
  return crypto.subtle.verify("HMAC", await key, signature, payload(id, match[1]));
}
