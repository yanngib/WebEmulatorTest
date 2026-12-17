# WebXR Emulator Test Bench

A small three.js WebXR scene for testing Meta's **Immersive Web Emulator** (IWE), both by hand and with automated tests.

The page can run in two modes:

| URL | What provides `navigator.xr` |
| --- | --- |
| `http://localhost:5199/` | Whatever the browser has: the **IWE Chrome/Edge extension** if it's enabled, or a real headset browser |
| `http://localhost:5199/?emulator=iwer` | **IWER**, the runtime behind IWE, installed in the page from npm (`iwer`), with the `@iwer/devui` overlay |

Extra query options: `&device=quest2|quest3|questpro` (default `quest3`) and `&devui=0` (no overlay; the tests use this).

## What it exercises

- `isSessionSupported` for `immersive-vr` / `immersive-ar` (shown in the HUD)
- Entering VR and AR sessions (AR hides the floor and background)
- Controller rays and hover highlight on cubes
- **Trigger** (`select*` events): recolors the cube you point at
- **Grip** (`squeeze*` events): grabs and releases a cube
- **Left thumbstick**: moves the player
- **Hand tracking**: hands are drawn as joint spheres
- A HUD with the live input sources, button/axis values and an event log

The app state is exposed as `window.__xrTest`. In IWER mode the emulated device is exposed as `window.__xrDevice`, so you can try things from the console:

```js
__xrDevice.controllers.right.updateButtonValue('trigger', 1)
__xrDevice.primaryInputMode = 'hand'
```

## Getting started

```bash
npm install
npm run dev          # http://localhost:5199
```

### Testing with the IWE extension

1. Install [Immersive Web Emulator](https://chromewebstore.google.com/detail/immersive-web-emulator/cgffilbpcibhmcfbgggfhfolhkfbhmik) in Chrome or Edge.
2. Open `http://localhost:5199/` (with no `?emulator`). Use `localhost`, not the LAN address Vite also prints: that is a separate domain, and not a secure context.
3. IWE 2.x is **off by default on every site**. Click the extension's toolbar icon (pin it via the puzzle-piece menu) to turn emulation on for `localhost`. The tab reloads and the icon switches to its active state. Click it again for a popup with **Stop**.
4. The HUD should now show `immersive-vr: supported`. Click **ENTER VR**.

If the HUD says "not supported", emulation isn't on for this site: you are seeing Chrome's own WebXR, which has no headset connected.

### On a real headset (Meta Quest)

WebXR needs a secure context, so plain `http://<your-ip>` won't work in the headset browser.

```bash
npm run dev:headset   # HTTPS with a self-signed cert on port 5443
```

Put the headset on the same Wi-Fi network, then in **Meta Quest Browser** open the `Network:` URL Vite prints (for example `https://192.168.1.20:5443`). The browser warns about the certificate: tap **Advanced**, then **Proceed**. Then press **ENTER VR** or **START AR**.

If the headset is in developer mode and connected over USB, you can skip HTTPS: run `adb reverse tcp:5199 tcp:5199` and open `http://localhost:5199`.

### Automated tests (Playwright + IWER)

```bash
npx playwright install chromium   # first run only
npm test                          # headless
npm run test:headed               # watch it happen
```

`tests/xr.spec.js` enters VR and AR, moves the emulated controllers, presses the trigger and grip, pushes the thumbstick and switches to hand tracking, then checks the app's state. The tests start the dev server for you, or reuse one already running on port 5199.

## Notes

- three's `VRButton` and `ARButton` both place themselves at the same spot on screen, so the page puts them in a flex row (`#xr-buttons`). Otherwise the AR button covers the VR button.
- The emulated `xr-standard` gamepads have empty (`null`) slots in `buttons`/`axes`, so code that reads them must handle `null`.
