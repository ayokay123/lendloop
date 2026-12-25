// HMAC-SHA256 request signing shared by both directions of the n8n integration.
// Signed string: `${timestamp}.${payload}`; the timestamp bounds replay.

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const MAX_SKEW_MS = 5 * 60 * 1000;

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function sign(secret: string, timestamp: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`));
  return toHex(mac);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verify(input: {
  secret: string | undefined;
  timestamp: string | null;
  signature: string | null;
  payload: string;
  now: number;
}): Promise<VerifyResult> {
  if (!input.secret) return { ok: false, reason: "signing secret not configured" };
  if (!input.timestamp || !input.signature) return { ok: false, reason: "missing signature headers" };
  const sentAt = Number(input.timestamp);
  if (!Number.isFinite(sentAt)) return { ok: false, reason: "invalid timestamp" };
  if (Math.abs(input.now - sentAt) > MAX_SKEW_MS) return { ok: false, reason: "timestamp outside allowed window" };
  const expected = await sign(input.secret, input.timestamp, input.payload);
  if (!timingSafeEqual(expected, input.signature.toLowerCase())) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}
