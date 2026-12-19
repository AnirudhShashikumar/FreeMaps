# FreeMaps

FreeMaps is a full-screen live location map. Allow location access to see the device's position and its reported accuracy. The camera follows as new fixes arrive. Pan or rotate to explore, then use the bottom-right crosshair to resume following.

Built with Next.js App Router, React, strict TypeScript, MapLibre GL JS, [OpenFreeMap Liberty](https://openfreemap.org/quick_start/), the browser Geolocation API, and CSS.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) and allow location access. To serve the production build locally, run `npm run build` followed by `npm start`. The development and build scripts prepare the version-matched MapLibre worker for same-origin loading.

## Verify

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Unit tests simulate location measurements and browser lifecycle events. Browser tests run against the production build using simulated locations, the locally served worker, and live OpenFreeMap tiles. They require internet access and exercise following, panning, recentering, mobile viewport sizes, permission retry, map retry, and WebGL failure.

## Deploy to Vercel

Import the repository into Vercel, use the **Next.js** preset, and deploy with the default build command. The project pins Node.js 24. No environment variables, API keys, database, or backend setup are required. Open the generated HTTPS URL on your devices. [Vercel’s Next.js guide](https://vercel.com/docs/frameworks/full-stack/nextjs)

## Test on physical devices

Open the HTTPS deployment in iPhone and iPad Safari, Android Chrome, and the desktop browsers you support. A plain HTTP address on a local network generally cannot request location from a phone.

1. Grant precise location outdoors. Check the first fix, blue dot, and accuracy area. Compare with a known landmark.
2. Walk a short route, stop, and check for drift or lag. Pan, rotate, and pinch to zoom. Recenter and confirm that following resumes at the chosen zoom.
3. Rotate the device and expand or collapse the browser toolbar. Check the control, attribution, and safe areas.
4. Deny location, restore access in browser settings, and retry. Switch away for 30 seconds and return. Confirm the app marks old fixes and resumes when a fresh one arrives.
5. Interrupt connectivity while moving the map and verify recovery when the connection returns.

## Location and privacy

High-accuracy mode is a request to the operating system. Accuracy and update cadence depend on hardware, browser and OS settings, permissions, and signal quality. Approximate permission and indoor use can yield coarse fixes. The map requires WebGL 2. The watcher pauses when the page is hidden and resumes when it returns. Mobile browsers can suspend pages while minimized or locked. [Browser geolocation requirements](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition)

An accepted fix provides the center and reported radius for the geographic accuracy area. The blue dot is smoothed within the fix's uncertainty and stops when measurements stop. After 25 seconds without a fresh fix, the last known dot and area appear gray.

Coordinates are processed in memory on the device. FreeMaps does not upload coordinates, persist location history, put location in the URL, or include analytics. OpenFreeMap receives requests for the visible map tiles, which can reveal the approximate area being viewed and the requester’s IP address.
