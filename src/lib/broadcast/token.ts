import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { createHttpClient } from "@ably/pubsub-server";
import { z } from "zod";
import { CHANNEL, DEVICE } from "./message.ts";

const WINDOW_MS = 60_000;
const ATTEMPT_LIMIT = 8;
const MAX_CLIENTS = 1024;
const codePattern = /^[A-Za-z0-9_-]{43}$/;
const digest = (value: string) => createHash("sha256").update(value).digest();
const noStore = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export function createTokenHandler(
  config: { key?: string; code?: string; vercel?: boolean },
  now = Date.now,
) {
  const attempts = new Map<string, { count: number; until: number }>();
  const expected = config.code && codePattern.test(config.code) ? digest(config.code) : null;

  function authorize(request: Request) {
    if (!expected) return 503;
    const forwarded = config.vercel ? request.headers.get("x-vercel-forwarded-for") : null;
    const client = forwarded && isIP(forwarded) ? forwarded : "local";
    const time = now();
    let key = client;
    if (!attempts.has(key) && attempts.size >= MAX_CLIENTS - 1) {
      for (const [id, attempt] of attempts) {
        if (attempt.until <= time) attempts.delete(id);
      }
      if (attempts.size >= MAX_CLIENTS - 1) key = "overflow";
    }
    const previous = attempts.get(key);
    const attempt = previous && previous.until > time ? previous : { count: 0, until: time + WINDOW_MS };
    if (attempt.count >= ATTEMPT_LIMIT) return 429;
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "");
    if (!match || !timingSafeEqual(digest(match[1]), expected)) {
      attempt.count += 1;
      attempts.set(key, attempt);
      return 401;
    }
    if (key !== "overflow") attempts.delete(key);
    return 200;
  }

  return async function issue(request: Request, role: "viewer" | "transmitter") {
    if (role === "transmitter") {
      const status = authorize(request);
      if (status !== 200) {
        const error = status === 401 ? "invalid_code" : status === 429 ? "too_many_attempts" : "unavailable";
        return Response.json({ error }, {
          status,
          headers: status === 429 ? { ...noStore, "Retry-After": "60" } : noStore,
        });
      }
    }
    try {
      if (!config.key) throw new Error("Missing Ably configuration");
      const client = createHttpClient({ key: config.key, logLevel: 0 });
      const capability = { [CHANNEL]: [role === "viewer" ? "message-subscribe" : "publish"] };
      const viewerId = z.uuid().safeParse(new URL(request.url).searchParams.get("viewer"));
      const token = await client.auth.createTokenRequest({
        capability: JSON.stringify(capability),
        ttl: role === "viewer" ? 1_800_000 : 600_000,
        clientId: role === "transmitter" ? DEVICE : `viewer-${viewerId.success ? viewerId.data : randomUUID()}`,
      });
      return Response.json(token, { headers: noStore });
    } catch {
      return Response.json({ error: "unavailable" }, { status: 503, headers: noStore });
    }
  };
}
