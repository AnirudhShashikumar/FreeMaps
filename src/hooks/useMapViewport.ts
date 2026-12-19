"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FollowMode } from "../lib/follow-mode.ts";
import type { MapIssue, MapView } from "../lib/map-view.ts";
import type { TrackedLocation } from "../types/location.ts";

export function useMapViewport() {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const latest = useRef<TrackedLocation | null>(null);
  const lastViewport = useRef<ReturnType<MapView["viewport"]>>(undefined);
  const [mode] = useState(() => new FollowMode());
  const current = useRef(false);
  const [mapIssue, setMapIssue] = useState<MapIssue | null>(null);
  const [mapAvailable, setMapAvailable] = useState(false);
  const [following, setFollowing] = useState(true);
  const [mapAttempt, setMapAttempt] = useState(0);

  const setCurrent = useCallback((value: boolean) => {
    current.current = value;
    view.current?.setCurrent(value);
  }, []);

  const onFix = useCallback((fix: TrackedLocation) => {
    latest.current = fix;
    view.current?.update(fix);
  }, []);

  const clearFix = useCallback(() => {
    latest.current = null;
    view.current?.clear();
  }, []);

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
        instance = mapModule.createMapView(element, mode, setFollowing, updateIssue, lastViewport.current);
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
  }, [mapAttempt, mode, retryMap]);

  function recenter() {
    if (latest.current) view.current?.recenter(latest.current);
  }

  return { container, onFix, clearFix, setCurrent, mapIssue, mapAvailable, following, retryMap, recenter };
}
