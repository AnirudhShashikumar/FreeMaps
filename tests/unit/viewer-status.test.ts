import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { acceptMessage, DEVICE, riderFix, trackingStatus, type LocationUpdate } from "../../src/lib/broadcast/message.ts";

const now = Date.parse("2026-12-19T00:00:00Z");
const location: LocationUpdate = {
  type: "location", deviceId: DEVICE, broadcastId: randomUUID(), startedAt: now - 1000,
  timestamp: now, sequence: 1, latitude: 37.77, longitude: -122.42, accuracy: 12, speed: null, heading: null,
};

test("uses measurement age and connectivity separately and honors explicit stop", () => {
  assert.equal(trackingStatus(null, "connected", now), "waiting");
  assert.equal(trackingStatus(location, "connected", now), "live");
  assert.equal(trackingStatus(location, "connected", now + 5000), "delayed");
  assert.equal(trackingStatus(location, "connected", now + 15_000), "lastKnown");
  assert.equal(trackingStatus(location, "disconnected", now), "lastKnown");
  assert.equal(trackingStatus({ type: "stopped", deviceId: DEVICE, startedAt: location.startedAt,
    broadcastId: location.broadcastId, timestamp: now, sequence: 2 }, "disconnected", now), "stopped");
});

test("validates coordinates, rejects delayed messages, and resets sequence for a newer broadcast", () => {
  assert.equal(acceptMessage(location, null, now)?.type, "location");
  for (const invalid of [{ latitude: Infinity }, { longitude: 181 }, { accuracy: -1 }, { heading: 360 },
    { timestamp: now + 31_000 }, { timestamp: now - 190_000 }, { deviceId: "other-device" }]) {
    assert.equal(acceptMessage({ ...location, ...invalid }, null, now), null);
  }
  assert.equal(acceptMessage(location, location, now), null);
  assert.equal(acceptMessage({ ...location, sequence: 2, timestamp: now - 1 }, location, now), null);
  const stop = { type: "stopped", deviceId: DEVICE, broadcastId: location.broadcastId,
    startedAt: location.startedAt, timestamp: now + 1000, sequence: 2 } as const;
  assert.ok(acceptMessage(stop, location, now));
  assert.equal(acceptMessage({ ...location, sequence: 3, timestamp: now + 1500 }, stop, now), null);
  const next = { ...location, broadcastId: randomUUID(), startedAt: now + 2000, timestamp: now + 2500 };
  assert.ok(acceptMessage(next, stop, now + 2500));
  assert.equal(acceptMessage({ ...stop, timestamp: now + 3000 }, next, now + 3000), null);
});

test("smooths small jitter while keeping the measured coordinate and accuracy", () => {
  const previous = riderFix(location, null);
  const next = { ...location, longitude: location.longitude + 0.00002 };
  const fix = riderFix(next, previous);
  assert.equal(fix.measurement.longitude, next.longitude);
  assert.equal(fix.measurement.accuracy, next.accuracy);
  assert.ok(fix.target.longitude > previous.target.longitude);
  assert.ok(fix.target.longitude < fix.measurement.longitude);
});
