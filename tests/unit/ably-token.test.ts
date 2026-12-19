import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { CHANNEL, DEVICE } from "../../src/lib/broadcast/message.ts";
import { createTokenHandler } from "../../src/lib/broadcast/token.ts";

const key = "test.demo:testing-secret";
const code = "T".repeat(43);
const wrongCode = "F".repeat(43);
const makeRequest = (credential?: string, viewer?: string) => new Request(
  `https://demo.example/api/ably/token${viewer ? `?viewer=${viewer}` : ""}`,
  credential ? { method: "POST", headers: { Authorization: `Bearer ${credential}` } } : undefined,
);

test("signs renewal-safe viewer requests with subscribe-only access on the fixed channel", async () => {
  const issue = createTokenHandler({ key, code });
  const viewer = randomUUID();
  const response = await issue(makeRequest(undefined, viewer), "viewer");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
  const token = await response.json();
  assert.equal(token.clientId, `viewer-${viewer}`);
  assert.deepEqual(JSON.parse(token.capability), { [CHANNEL]: ["message-subscribe"] });
  assert.ok(token.mac);
  assert.ok(!JSON.stringify(token).includes(key) && !JSON.stringify(token).includes(code));
});

test("rejects invalid credentials and limits failed attempts before issuing a publish-only token", async () => {
  let now = 0;
  const issue = createTokenHandler({ key, code }, () => now);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    assert.equal((await issue(makeRequest(wrongCode), "transmitter")).status, 401);
  }
  assert.equal((await issue(makeRequest(code), "transmitter")).status, 429);
  assert.equal((await issue(makeRequest(), "viewer")).status, 200);
  now += 60_000;
  assert.equal((await issue(makeRequest(), "transmitter")).status, 401);
  const response = await issue(makeRequest(code), "transmitter");
  assert.equal(response.status, 200);
  const token = await response.json();
  assert.equal(token.clientId, DEVICE);
  assert.equal(token.ttl, 600_000);
  assert.deepEqual(JSON.parse(token.capability), { [CHANNEL]: ["publish"] });
});
