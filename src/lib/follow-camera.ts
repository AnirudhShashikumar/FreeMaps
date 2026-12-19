import type { Map as LibreMap, MapMovementEvent } from "maplibre-gl";
import type { Coordinate, TrackedLocation } from "../types/location.ts";
import { FollowMode } from "./follow-mode.ts";
import { distanceMeters, longitudeNear } from "./geo.ts";

export function createFollowCamera(
  map: LibreMap,
  mode: FollowMode,
  motion: MediaQueryList,
  onChange: (following: boolean) => void,
) {
  let cameraFlight = false;
  let catchUp: number | null = null;
  let displayed: Coordinate | null = null;
  let pending: TrackedLocation | null = null;
  const pointers = new Set<number>();
  const surface = map.getCanvasContainer();

  function coordinates(position: Coordinate): [number, number] {
    return [longitudeNear(position.longitude, map.getCenter().lng), position.latitude];
  }

  function follow(position: Coordinate) {
    displayed = position;
    if (!mode.following || cameraFlight || pointers.size > 0 || map.isMoving()) return;

    const center = map.getCenter();
    if (distanceMeters({ latitude: center.lat, longitude: center.lng }, position) < 0.8) return;
    if (map.project(coordinates(position)).dist(map.project(center)) < 1.5) return;
    map.jumpTo({ center: coordinates(position) });
  }

  function move(position: Coordinate, zoom: number, fly: boolean) {
    if (catchUp !== null) cancelAnimationFrame(catchUp);
    cameraFlight = true;
    const options = { center: coordinates(position), zoom, bearing: 0, pitch: 0 };
    if (motion.matches) {
      map.jumpTo(options);
      cameraFlight = false;
    } else if (fly) {
      map.flyTo({ ...options, duration: 800 });
    } else {
      map.easeTo({ ...options, duration: 360 });
    }
  }

  function frame(fix: TrackedLocation) {
    if (!mode.following) return;
    if (pointers.size > 0 || map.isMoving()) {
      pending = fix;
      return;
    }
    pending = null;
    const framing = mode.framing(fix.measurement.accuracy, map.getZoom());
    if (framing) move(fix.target, framing.zoom, framing.initial);
    else if (fix.jump) move(fix.target, map.getZoom(), true);
  }

  function recenter(fix: TrackedLocation) {
    mode.recenter();
    pending = null;
    onChange(true);
    map.stop();
    const framing = mode.framing(fix.measurement.accuracy, map.getZoom());
    const center = map.getCenter();
    const far = distanceMeters({ latitude: center.lat, longitude: center.lng }, fix.target) > 1_500;
    move(fix.target, framing?.zoom ?? map.getZoom(), Boolean(framing?.initial || far));
  }

  function explore(event: MapMovementEvent) {
    if (!event.originalEvent || !mode.following) return;
    mode.explore();
    pending = null;
    onChange(false);
  }

  function onMoveStart(event: MapMovementEvent) {
    if (event.originalEvent instanceof KeyboardEvent && event.originalEvent.key.startsWith("Arrow")) {
      explore(event);
    }
  }

  function onZoomStart(event: MapMovementEvent) {
    if (event.originalEvent) mode.userZoomed();
  }

  function scheduleCatchUp() {
    if (catchUp !== null) cancelAnimationFrame(catchUp);
    catchUp = requestAnimationFrame(() => {
      catchUp = null;
      if (pending) frame(pending);
      if (displayed) follow(displayed);
    });
  }

  function onMoveEnd(event: MapMovementEvent) {
    if (!cameraFlight && !event.originalEvent && !pending) return;
    cameraFlight = false;
    scheduleCatchUp();
  }

  // A press can interrupt a camera flight before MapLibre emits dragstart.
  function onPointerDown(event: PointerEvent) {
    pointers.add(event.pointerId);
  }

  function onPointerEnd(event: PointerEvent) {
    if (pointers.delete(event.pointerId) && pointers.size === 0) scheduleCatchUp();
  }

  function onBlur() {
    pointers.clear();
  }

  map.on("dragstart", explore);
  map.on("rotatestart", explore);
  map.on("pitchstart", explore);
  map.on("movestart", onMoveStart);
  map.on("zoomstart", onZoomStart);
  map.on("moveend", onMoveEnd);
  surface.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerEnd);
  window.addEventListener("pointercancel", onPointerEnd);
  window.addEventListener("blur", onBlur);

  return {
    frame,
    follow,
    recenter,
    clear() {
      pending = null;
      displayed = null;
      if (cameraFlight) map.stop();
    },
    dispose() {
      if (catchUp !== null) cancelAnimationFrame(catchUp);
      map.off("dragstart", explore);
      map.off("rotatestart", explore);
      map.off("pitchstart", explore);
      map.off("movestart", onMoveStart);
      map.off("zoomstart", onZoomStart);
      map.off("moveend", onMoveEnd);
      surface.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      window.removeEventListener("blur", onBlur);
    },
  };
}
