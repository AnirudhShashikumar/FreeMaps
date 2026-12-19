import assert from "node:assert/strict";
import { test } from "node:test";
import { accuracyArea, distanceMeters, interpolateCoordinate, isCoordinate } from "../../src/lib/geo.ts";

test("validates finite latitude and longitude within the legal ranges", () => {
  assert.ok(isCoordinate({ latitude: 90, longitude: -180 }));
  assert.ok(isCoordinate({ latitude: -90, longitude: 180 }));
  assert.ok(isCoordinate({ latitude: 0, longitude: 0 }));
  for (const [latitude, longitude] of [[91, 0], [-91, 0], [0, 181], [0, -181], [NaN, 0], [0, Infinity]]) {
    assert.equal(isCoordinate({ latitude, longitude }), false);
  }
});

test("computes spherical distances and takes the short way across the dateline", () => {
  const origin = { latitude: 0, longitude: 0 };
  assert.equal(distanceMeters(origin, origin), 0);
  assert.ok(Math.abs(distanceMeters(origin, { latitude: 0, longitude: 1 }) - 111_195) < 1);
  const west = { latitude: 0, longitude: 179.999 };
  const east = { latitude: 0, longitude: -179.999 };
  assert.ok(Math.abs(distanceMeters(west, east) - 222.39) < 0.1);
  assert.ok(Math.abs(interpolateCoordinate(west, east, 0.5).longitude) >= 179.999);
});

test("constructs a closed accuracy polygon with vertices at the reported radius", () => {
  for (const latitude of [0, 37.77, 80]) {
    const center = { latitude, longitude: 40 };
    const area = accuracyArea(center, 135).geometry;
    assert.equal(area.type, "Polygon");
    if (area.type !== "Polygon") return;
    const [vertices] = area.coordinates;
    assert.equal(vertices.length, 65);
    assert.deepEqual(vertices[0], vertices.at(-1));
    for (const [longitude, latitude] of vertices) {
      assert.ok(Math.abs(distanceMeters(center, { latitude, longitude }) - 135) < 0.001);
    }
  }
});

test("splits the accuracy area at the antimeridian and closes polar areas", () => {
  const area = accuracyArea({ latitude: -15, longitude: 179.999 }, 500).geometry;
  assert.equal(area.type, "MultiPolygon");
  if (area.type !== "MultiPolygon") return;
  assert.equal(area.coordinates.length, 2);
  for (const [ring] of area.coordinates) {
    assert.deepEqual(ring[0], ring.at(-1));
    assert.ok(ring.every(([longitude, latitude]) => isCoordinate({ longitude, latitude })));
  }
  for (const pole of [90, -90]) {
    const polar = accuracyArea({ latitude: pole, longitude: 42 }, 500).geometry;
    const rings = polar.type === "Polygon" ? polar.coordinates : polar.coordinates.flat();
    assert.ok(rings.some((ring) => ring.some(([, latitude]) => latitude === pole)));
    assert.ok(rings.every((ring) => ring.every(([longitude, latitude]) => isCoordinate({ longitude, latitude }))));
  }
});
