import assert from "node:assert/strict";
import { test } from "node:test";
import { LocationTracker } from "../../src/lib/geolocation.ts";
import { STALE_AFTER_MS } from "../../src/lib/location-filter.ts";
import type { LocationState, TrackedLocation } from "../../src/types/location.ts";

function harness({ secure = true, supported = true, permissionState }: {
  secure?: boolean;
  supported?: boolean;
  permissionState?: PermissionState;
} = {}) {
  let now = 1_800_000_000_000;
  let nextId = 0;
  const timers = new Map<number, { at: number; call: () => void }>();
  const active = new Set<number>();
  const cleared: number[] = [];
  const calls: { success: PositionCallback; error?: PositionErrorCallback | null; options?: PositionOptions }[] = [];
  const states: LocationState[] = [];
  const fixes: TrackedLocation[] = [];
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const permission = Object.assign(new EventTarget(), { state: permissionState, onchange: null, name: "geolocation" as const });
  const browser = Object.assign(new EventTarget(), {
    isSecureContext: secure,
    navigator: {
      permissions: permissionState === undefined ? undefined : {
        query: async () => permission as PermissionStatus,
      },
      geolocation: supported ? {
        getCurrentPosition() { assert.fail("Geolocation polling"); },
        watchPosition(success: PositionCallback, error?: PositionErrorCallback | null, options?: PositionOptions) {
          const id = calls.push({ success, error, options });
          active.add(id);
          assert.equal(active.size, 1);
          return id;
        },
        clearWatch(id: number) {
          cleared.push(id);
          active.delete(id);
        },
      } : undefined,
    },
    setTimeout(call: () => void, delay = 0) {
      const id = ++nextId;
      timers.set(id, { at: now + delay, call });
      return id;
    },
    clearTimeout(id?: number) {
      if (id !== undefined) timers.delete(id);
    },
  });
  const tracker = new LocationTracker(browser, document, (state) => states.push(state), (fix) => fixes.push(fix), () => now);

  return {
    tracker, browser, states, fixes, calls, cleared, active, timers,
    advance(ms = 0) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.call();
      }
    },
    visibility(value: DocumentVisibilityState) {
      document.visibilityState = value;
      document.dispatchEvent(new Event("visibilitychange"));
    },
    permission(value: PermissionState) {
      permission.state = value;
      permission.dispatchEvent(new Event("change"));
    },
    fix(index = calls.length - 1, age = 0, accuracy = 10) {
      const coords = { latitude: 37.77, longitude: -122.42, accuracy, altitude: 22, altitudeAccuracy: null, heading: 45, speed: 2 };
      calls[index].success({ coords, timestamp: now - age } as GeolocationPosition);
    },
    error(code: number) {
      calls.at(-1)?.error?.({ code } as GeolocationPositionError);
    },
  };
}

test("opens one high-accuracy watcher and cancels the Strict Mode probe", () => {
  const env = harness();
  env.tracker.start();
  env.tracker.dispose();
  env.advance();
  assert.equal(env.calls.length, 0);
  env.tracker.start();
  env.tracker.start();
  env.advance();
  assert.equal(env.calls.length, 1);
  assert.deepEqual(env.calls[0].options, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
  env.fix();
  assert.equal(env.fixes[0].measurement.altitude, 22);
  assert.equal(env.fixes[0].measurement.heading, 45);
  assert.equal(env.fixes[0].measurement.speed, 2);
  env.tracker.dispose();
  env.fix();
  env.visibility("hidden");
  env.visibility("visible");
  assert.deepEqual(env.cleared, [1]);
  assert.equal(env.fixes.length, 1);
  assert.equal(env.calls.length, 1);
  assert.equal(env.timers.size, 0);
});

test("reacquires on foregrounding and ignores callbacks from a closed watcher", () => {
  const env = harness();
  env.tracker.start();
  env.advance();
  env.fix();
  env.visibility("hidden");
  assert.deepEqual(env.cleared, [1]);
  env.advance(STALE_AFTER_MS + 1000);
  env.fix(0);
  assert.equal(env.fixes.length, 1);
  env.visibility("visible");
  env.browser.dispatchEvent(new Event("pageshow"));
  assert.equal(env.calls.length, 2);
  assert.deepEqual(env.states.at(-1), { condition: "stale", hasFix: true, isCurrent: false });
  env.fix(1, STALE_AFTER_MS + 1000);
  assert.equal(env.fixes.length, 1);
  env.fix();
  assert.equal(env.states.at(-1)?.condition, "live");
  env.tracker.dispose();
});

test("marks a silent watch stale and recovers from unavailable and timeout errors", () => {
  const env = harness();
  env.tracker.start();
  env.advance();
  env.error(3);
  assert.equal(env.states.at(-1)?.condition, "timeout");
  env.fix(undefined, 0, 100);
  assert.equal(env.states.at(-1)?.condition, "weak");
  env.advance(1000);
  env.error(2);
  assert.deepEqual(env.states.at(-1), { condition: "unavailable", hasFix: true, isCurrent: false });
  env.fix();
  assert.equal(env.states.at(-1)?.condition, "live");
  env.advance(STALE_AFTER_MS);
  assert.equal(env.states.at(-1)?.condition, "stale");
  assert.equal(env.calls.length, 1);
  env.fix();
  assert.equal(env.states.at(-1)?.condition, "live");
  env.tracker.dispose();
});

test("reports denial, supports a retry, and recovers when browser permissions change", async () => {
  const env = harness({ permissionState: "prompt" });
  env.tracker.start();
  env.advance();
  await Promise.resolve();
  env.error(1);
  assert.equal(env.states.at(-1)?.condition, "denied");
  assert.equal(env.active.size, 0);
  env.tracker.retry();
  assert.deepEqual([...env.active], [2]);
  env.permission("denied");
  assert.equal(env.active.size, 0);
  env.permission("granted");
  assert.equal(env.states.at(-1)?.condition, "acquiring");
  env.fix();
  assert.equal(env.states.at(-1)?.condition, "live");
  env.tracker.dispose();
  env.permission("denied");
  assert.equal(env.states.at(-1)?.condition, "live");
});

test("distinguishes insecure and unsupported environments without attempting a watch", () => {
  for (const [env, condition] of [
    [harness({ secure: false }), "insecure"],
    [harness({ supported: false }), "unsupported"],
  ] as const) {
    env.tracker.start();
    assert.equal(env.states.at(-1)?.condition, condition);
    assert.equal(env.calls.length, 0);
  }
});
