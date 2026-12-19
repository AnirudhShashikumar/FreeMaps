import assert from "node:assert/strict";
import { test } from "node:test";
import { distanceMeters } from "../../src/lib/geo.ts";
import { isFresh, LocationFilter, STALE_AFTER_MS } from "../../src/lib/location-filter.ts";
import type { LocationFix } from "../../src/types/location.ts";

const start = 1_800_000_000_000;
function sample(east: number, offset: number, accuracy = 8, speed: number | null = null): LocationFix {
  return { latitude: 0, longitude: east / 111_195, accuracy, speed, altitude: null, heading: null, timestamp: start + offset };
}

test("dampens stationary jitter and preserves each raw measurement", () => {
  const filter = new LocationFilter();
  const first = sample(0, 0);
  assert.ok(filter.add(first, first.timestamp));
  for (const [index, east] of [3, -3, 2.5, -3.5, 3, -2].entries()) {
    const fix = sample(east, (index + 1) * 1000, 11, 0);
    const tracked = filter.add(fix, fix.timestamp);
    assert.ok(tracked);
    assert.equal(tracked.measurement, fix);
    assert.ok(distanceMeters(tracked.target, first) < 1.25);
  }
});

for (const [label, speed] of [["walking", 1.6], ["cycling", 7], ["driving", 29]] as const) {
  test(`keeps up with ${label}`, () => {
    const filter = new LocationFilter();
    for (let index = 0; index < 10; index += 1) {
      const fix = sample(index * speed, index * 1000, 9, speed);
      const tracked = filter.add(fix, fix.timestamp);
      assert.ok(tracked);
      assert.equal(tracked.jump, false);
      assert.ok(distanceMeters(tracked.target, fix) < Math.max(0.3, speed * 0.15));
    }
  });
}

test("accepts a coarse first fix, corrects it when accuracy improves, and tolerates later coarse readings", () => {
  const filter = new LocationFilter();
  const coarse = sample(380, 0, 600);
  const precise = sample(0, 1000, 8);
  assert.ok(filter.add(coarse, coarse.timestamp));
  const corrected = filter.add(precise, precise.timestamp);
  assert.deepEqual(corrected?.target, precise);
  assert.ok(corrected?.jump);
  const weak = sample(7, 2000, 110);
  assert.equal(filter.add(weak, weak.timestamp)?.measurement, weak);
});

test("waits for corroboration on an outlier and recovers from a genuine relocation", () => {
  const filter = new LocationFilter();
  filter.add(sample(0, 0), start);
  assert.equal(filter.add(sample(4000, 1000, 5000), start + 1000), null);
  assert.ok(filter.add(sample(1, 2000), start + 2000));
  assert.equal(filter.add(sample(5000, 3000), start + 3000), null);
  const relocation = sample(5005, 4000);
  const tracked = filter.add(relocation, relocation.timestamp);
  assert.ok(tracked?.jump);
  assert.deepEqual(tracked?.target, relocation);
});

test("rejects stale, future, unordered, invalid, and nonfinite readings", () => {
  const filter = new LocationFilter();
  const valid = sample(0, 0);
  assert.equal(filter.add({ ...valid, latitude: 200 }, start), null);
  assert.equal(filter.add({ ...valid, longitude: Infinity }, start), null);
  assert.equal(filter.add({ ...valid, accuracy: NaN }, start), null);
  assert.equal(filter.add({ ...valid, accuracy: -1 }, start), null);
  assert.equal(filter.add(valid, start + STALE_AFTER_MS), null);
  assert.equal(filter.add(valid, start - 60_000), null);
  assert.equal(isFresh(NaN, start), false);
  assert.ok(filter.add(valid, start));
  assert.equal(filter.add(sample(0, -1), start), null);
  assert.equal(filter.add({ ...valid }, start), null);
});

test("reanchors the render target after a long gap", () => {
  const filter = new LocationFilter();
  assert.ok(filter.add(sample(0, 0), start));
  const fresh = sample(300, STALE_AFTER_MS + 5000, 14);
  assert.deepEqual(filter.add(fresh, fresh.timestamp)?.target, fresh);
});
