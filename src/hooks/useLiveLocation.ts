"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { INITIAL_LOCATION_STATE, LocationTracker } from "../lib/geolocation.ts";
import type { TrackedLocation } from "../types/location.ts";

export function useLiveLocation(onFix: (fix: TrackedLocation) => void) {
  const [state, setState] = useState(INITIAL_LOCATION_STATE);
  const tracker = useRef<LocationTracker | null>(null);

  useEffect(() => {
    const subscription = new LocationTracker(window, document, setState, onFix);
    tracker.current = subscription;
    subscription.start();

    return () => {
      tracker.current = null;
      subscription.dispose();
    };
  }, [onFix]);

  const retry = useCallback(() => tracker.current?.retry(), []);
  return { state, retry };
}
