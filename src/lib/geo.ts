import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { Coordinate } from "../types/location.ts";

const EARTH_RADIUS = 6_371_008.8;
const RAD = Math.PI / 180;
const CIRCLE_STEPS = 64;

export function isCoordinate({ latitude, longitude }: Coordinate): boolean {
  return (
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function wrapLongitude(longitude: number): number {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

export function longitudeNear(longitude: number, reference: number): number {
  return reference + wrapLongitude(longitude - reference);
}

export function distanceMeters(a: Coordinate, b: Coordinate): number {
  const latitudeDelta = (b.latitude - a.latitude) * RAD;
  const longitudeDelta = wrapLongitude(b.longitude - a.longitude) * RAD;
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function interpolateCoordinate(a: Coordinate, b: Coordinate, fraction: number): Coordinate {
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * fraction,
    longitude: wrapLongitude(a.longitude + wrapLongitude(b.longitude - a.longitude) * fraction),
  };
}

type Point = [longitude: number, latitude: number];

function clipAtLongitude(points: Point[], boundary: number, keepEast: boolean): Point[] {
  const result: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const previous = points[(index + points.length - 1) % points.length];
    const inside = keepEast ? point[0] >= boundary : point[0] <= boundary;
    const previousInside = keepEast ? previous[0] >= boundary : previous[0] <= boundary;
    if (inside !== previousInside) {
      const fraction = (boundary - previous[0]) / (point[0] - previous[0]);
      result.push([boundary, previous[1] + (point[1] - previous[1]) * fraction]);
    }
    if (inside) result.push(point);
  }
  return result;
}

function splitAtDateline(points: Point[]): Point[][] {
  const longitudes = points.map(([longitude]) => longitude);
  const firstWorld = Math.floor((Math.min(...longitudes) + 180) / 360);
  const lastWorld = Math.ceil((Math.max(...longitudes) - 180) / 360);
  const rings: Point[][] = [];

  for (let world = firstWorld; world <= lastWorld; world += 1) {
    const offset = world * 360;
    const west = clipAtLongitude(points, offset - 180, true);
    const segment = clipAtLongitude(west, offset + 180, false);
    if (segment.length < 3) continue;
    const ring: Point[] = segment.map(([longitude, latitude]) => [longitude - offset, latitude]);
    ring.push(ring[0]);
    rings.push(ring);
  }
  return rings;
}

// Each vertex is a great-circle destination at the reported distance from the center.
export function accuracyArea(center: Coordinate, meters: number): Feature<Polygon | MultiPolygon> {
  const latitude = center.latitude * RAD;
  const angularRadius = Math.min(Math.PI, meters / EARTH_RADIUS);
  const nearPole = angularRadius > Math.PI / 2 - Math.abs(latitude);
  const bothPoles = angularRadius > Math.PI / 2 + Math.abs(latitude);

  if (bothPoles) {
    const world: Point[] = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]];
    if (angularRadius >= Math.PI) {
      return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world] } };
    }
    const antipode = {
      latitude: -center.latitude,
      longitude: wrapLongitude(center.longitude + 180),
    };
    const excluded = accuracyArea(antipode, (Math.PI - angularRadius) * EARTH_RADIUS).geometry;
    const holes = excluded.type === "Polygon" ? excluded.coordinates : excluded.coordinates.flat();
    return {
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [world, ...holes.map((ring) => ring.toReversed())] },
    };
  }

  const points: Point[] = [];
  let longitude = center.longitude;
  for (let index = 0; index <= CIRCLE_STEPS; index += 1) {
    const bearing = (-2 * Math.PI * index) / CIRCLE_STEPS;
    const sinLatitude =
      Math.sin(latitude) * Math.cos(angularRadius) +
      Math.cos(latitude) * Math.sin(angularRadius) * Math.cos(bearing);
    const edgeLatitude = Math.asin(Math.max(-1, Math.min(1, sinLatitude)));
    const delta = Math.atan2(
      Math.sin(bearing) * Math.sin(angularRadius) * Math.cos(latitude),
      Math.cos(angularRadius) - Math.sin(latitude) * Math.sin(edgeLatitude),
    );
    // The azimuth formulation is indeterminate when the center is exactly at a pole.
    const angle = Math.abs(center.latitude) === 90 ? Math.PI - bearing * Math.sign(latitude) : delta;
    longitude = longitudeNear(center.longitude + angle / RAD, longitude);
    points.push([longitude, edgeLatitude / RAD]);
  }

  if (nearPole) {
    const pole = Math.sign(latitude) * 90;
    points.push([longitude, pole], [points[0][0], pole]);
  } else {
    points.pop();
  }

  const rings = splitAtDateline(points);
  return {
    type: "Feature",
    properties: {},
    geometry: rings.length === 1
      ? { type: "Polygon", coordinates: rings }
      : { type: "MultiPolygon", coordinates: rings.map((ring) => [ring]) },
  };
}
