# Smart Helmet live location demo

One phone shares its GPS from `/transmit`. Everyone opening `/` sees that phone’s location without an account or a location permission prompt. Use the same production `/` URL in every emergency SMS. The existing map runs on MapLibre and [OpenFreeMap Liberty](https://openfreemap.org/quick_start/).

## Set up Ably

1. In the [Ably dashboard](https://ably.com/dashboard), create a Pub/Sub application. Open **API Keys**, create or select a key, and copy the full `appId.keyId:secret` value. For a restricted key, grant `publish` and `message-subscribe` on `smart-helmet-live-location`. Leave channel rules for persisted history and persist-last-message disabled. [Ably capabilities](https://ably.com/docs/auth/capabilities)
2. Generate a separate transmitter code with Node.js 24. Give it only to the designated phone’s operator.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

3. Copy [.env.example](.env.example) to `.env.local` and set `ABLY_API_KEY` and `TRANSMITTER_ACCESS_CODE`. Keep both server-side and out of source control.

   ```sh
   npm ci
   cp .env.example .env.local
   # Fill in both values before starting.
   npm run dev
   ```

Open [localhost:3000](http://localhost:3000). Use HTTPS for the two-phone demo because a plain HTTP LAN address usually cannot access phone GPS.

## Deploy to Vercel

Import the repository using the **Next.js** preset, Node.js 24, and the default build command. In **Settings → Environment Variables**, add both variables to **Production**, then deploy or redeploy. Use the project’s stable HTTPS domain and ensure it is publicly accessible to SMS recipients. [Vercel environment variables](https://vercel.com/docs/environment-variables)

## Run the demo

1. On the designated phone, open `https://YOUR-PROJECT.vercel.app/transmit`. Enter the code, tap **Start Transmitting**, and allow precise location. Wait until **Last sent** appears.
2. Tap **Copy Viewing Link**. Open that link on another phone or laptop. The viewer should show the rider dot and GPS accuracy without asking for device location. Open it on a third device to check simultaneous viewers.
3. Keep the transmitter page visible and walk a short route. Check marker motion, pan and recenter on a viewer, then briefly interrupt the network. Verify that the last known location remains visible and that a fresh fix restores Live. Put the same permanent root URL in the helmet’s existing SMS message.
4. Tap **Stop Transmitting**. When the stop signal reaches Ably, viewers show **Transmission stopped** and the marker clears. If the transmitter is offline when stopped, viewers age out to **Last known location** and the phone stops sharing locally.

An active transmitter requests a screen wake lock where supported. A phone can suspend browser GPS when the screen locks or the browser moves to the background. Keep the transmitter tab visible and the phone awake during the demo. Updates depend on real GPS fixes, with uploads capped at roughly once a second.

Anyone with the public URL can see the shared location. Ably can replay the most recent message from its short-lived buffer when available. The app requests one replayed message and uses no persistent location history. OpenFreeMap requests reveal the area being viewed to the map provider. Password attempts are limited per server instance. [Ably rewind](https://ably.com/docs/channels/options/rewind)

## Verify

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The browser suite uses simulated GPS, a mocked Ably service, and live OpenFreeMap assets. Verify hosted Ably and the two-device GPS flow after configuring the production credentials.
