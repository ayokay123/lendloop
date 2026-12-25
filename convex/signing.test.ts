import { describe, expect, it } from "vitest";
import { sign, verify } from "./lib/signing";

const secret = "test-secret";
const now = 1_800_000_000_000;

describe("signing", () => {
  it("matches an independently computed HMAC-SHA256 (openssl)", async () => {
    expect(await sign(secret, String(now), "body")).toBe("2fdbe7a0ea1bce6d2b36ba3fd049c8a9ecc13d890cc86ac9f87546f81d4a7ebd");
  });

  it("accepts a fresh, correctly signed payload", async () => {
    const signature = await sign(secret, String(now), "body");
    expect(await verify({ secret, timestamp: String(now), signature, payload: "body", now })).toEqual({ ok: true });
  });

  it("rejects a tampered payload, a wrong secret, a stale timestamp and missing headers", async () => {
    const timestamp = String(now);
    const signature = await sign(secret, timestamp, "body");
    expect((await verify({ secret, timestamp, signature, payload: "other", now })).ok).toBe(false);
    expect((await verify({ secret: "nope", timestamp, signature, payload: "body", now })).ok).toBe(false);
    expect((await verify({ secret, timestamp, signature, payload: "body", now: now + 6 * 60_000 })).ok).toBe(false);
    expect((await verify({ secret, timestamp: null, signature, payload: "body", now })).ok).toBe(false);
    expect((await verify({ secret: undefined, timestamp, signature, payload: "body", now })).ok).toBe(false);
  });
});
