"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveLocation } from "../hooks/useLiveLocation.ts";
import { FollowMode } from "../lib/follow-mode.ts";
import type { MapIssue, MapView } from "../lib/map-view.ts";
import type { TrackedLocation } from "../types/location.ts";
import { LocationStatus } from "./LocationStatus.tsx";
import { RecenterButton } from "./RecenterButton.tsx";

export function LiveMap() {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const latest = useRef<TrackedLocation | null>(null);
  const lastViewport = useRef<ReturnType<MapView["viewport"]>>(undefined);
  const mode = useRef(new FollowMode());
  const current = useRef(false);
  const [mapIssue, setMapIssue] = useState<MapIssue | null>(null);
  const [mapAvailable, setMapAvailable] = useState(false);
  const [following, setFollowing] = useState(true);
  const [mapAttempt, setMapAttempt] = useState(0);

  const onFix = useCallback((fix: TrackedLocation) => {
    latest.current = fix;
    current.current = true;
    view.current?.setCurrent(true);
    view.current?.update(fix);
  }, []);

  const { state, retry: retryLocation } = useLiveLocation(onFix);
  useEffect(() => {
    current.current = state.isCurrent;
    view.current?.setCurrent(state.isCurrent);
  }, [state.isCurrent]);

  const retryMap = useCallback(() => {
    setMapIssue(null);
    setMapAvailable(false);
    setMapAttempt((attempt) => attempt + 1);
  }, []);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let instance: MapView | null = null;
    let issue: MapIssue | null = null;

    function updateIssue(next: MapIssue | null) {
      issue = next;
      setMapIssue(next);
      setMapAvailable(next !== "webgl" && instance !== null);
    }

    void import("../lib/map-view.ts").then((mapModule) => {
      if (disposed) return;
      try {
        instance = mapModule.createMapView(element, mode.current, setFollowing, updateIssue, lastViewport.current);
        view.current = instance;
        setMapAvailable(true);
        instance.setCurrent(current.current);
        if (latest.current) instance.update(latest.current);
      } catch (error) {
        updateIssue(mapModule.getMapIssue(error));
      }
    }).catch(() => {
      if (!disposed) updateIssue("network");
    });

    function onOnline() {
      if (issue === "network") retryMap();
    }
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.removeEventListener("online", onOnline);
      if (instance) lastViewport.current = instance.viewport();
      instance?.dispose();
      view.current = null;
    };
  }, [mapAttempt, retryMap]);

  function recenter() {
    if (latest.current) view.current?.recenter(latest.current);
  }

  return (
    <main className="map-screen" aria-label="FreeMaps live location">
      <div ref={container} className="map-canvas" />
      <LocationStatus state={state} mapIssue={mapIssue} onRetryLocation={retryLocation} onRetryMap={retryMap} />
      <RecenterButton
        following={following && state.hasFix}
        disabled={!mapAvailable || !state.hasFix}
        onClick={recenter}
      />
    </main>
  );
}
