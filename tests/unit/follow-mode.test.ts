import assert from "node:assert/strict";
import { test } from "node:test";
import { FollowMode } from "../../src/lib/follow-mode.ts";

test("follows by default, frames a coarse fix, and zooms in for a better fix", () => {
  const mode = new FollowMode();
  assert.equal(mode.following, true);
  const coarse = mode.framing(350, 1.8);
  assert.ok(coarse?.initial);
  assert.ok(coarse.zoom < 15);
  assert.deepEqual(mode.framing(6, coarse.zoom), { initial: false, zoom: 17.5 });
  assert.equal(mode.framing(100, 17.5), null);
});

test("manual exploration detaches follow and recenter preserves the user's zoom", () => {
  const mode = new FollowMode();
  mode.explore();
  mode.userZoomed();
  assert.equal(mode.following, false);
  assert.equal(mode.framing(5, 12), null);
  mode.recenter();
  assert.equal(mode.following, true);
  assert.deepEqual(mode.framing(5, 12), { initial: true, zoom: 12 });
  assert.equal(mode.framing(5, 13), null);
});
