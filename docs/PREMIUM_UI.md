# Precision UI and optional React Three Fiber presence

The dashboard, quick overlay and native character controls share a neutral
graphite / silver / teal appearance. Both OS light and dark schemes are
supported; form, navigation, chat, accessibility labels and existing IPC
flows remain intact. The responsive web/mobile shell deliberately uses the
static existing CompanionDesk logo rather than a WebGL renderer.

## Local 3D rendering
The chat header contains an original dimensional C-and-dot mark based on the
existing CompanionDesk artwork. It uses the real React Three Fiber renderer
([pmndrs/react-three-fiber](https://github.com/pmndrs/react-three-fiber)),
Three.js, React 19 and esbuild. All versions are pinned in the lockfile. The
upstream Fiber MIT notice, absent from the npm tarball, is recorded in
`ui/licenses/react-three-fiber.LICENSE`; the build collects upstream
license notices for every bundled package. No downloaded textures or HDR,
CDN, paid API, new inference loop, screenshot, sensor or permission is used.

The optional scene observes only two existing DOM states: local-model
availability and whether Ask is disabled during work. A user can disable it
in About me → Appearance. It loads only when the chat header is actually
visible, the window is visible, motion is allowed and the available width
exceeds 640px. The GPU renderer uses demand rendering, low-power preference,
a 1.5x DPR cap, one 64px procedural reflection, simple meshes and hover-only
damped motion. No permanent animation loop, physics engine, shadows or
postprocessing. Navigation, visibility, reduced motion, graphics failure
and opt-out release the React/WebGL root; the static mark is an immediate
fallback. This 3D mark is UI, not a replacement for the V2 2D desktop
character or production Byte character assets.

## Development and packaging
- `npm ci`, then `npm start` (prestart bundles the optional scene).
- `npm run build:presence` rebuilds the local IIFE and license files in
  ignored `renderer/vendor/`. Existing Electron CSP stays unchanged.
- Electron-builder's beforePack hook produces the scene for every desktop
  bundle, including direct release/staging build paths. `npm run build:web`
  copies the shared CSS and existing static icon without the 3D bundle.
- `npm test` exercises the existing app and presence lifecycle guards.
- If using `electron .` directly before building the bundle, the static
  mark remains usable.

## Validation and device follow-up
The isolated desktop HTML/CSS and real Fiber scene were rendered using
headless Chromium with software WebGL, including OS light/dark and a
390px mobile-sized viewport. The harness exercised visible mounting,
navigation disposal, reduced-motion fallback and overflow; it deliberately
did not simulate an AI response or claim an Electron or macOS device demo.
The minified 3D JavaScript bundle measured about 1.12 MiB on disk at
implementation time; it is loaded on demand only. These are not M1
CPU/GPU, battery or RAM measurements. Before release, verify the new look
in the native Electron app on the MacBook Air M1, including GPU memory
after repeated navigation, disabled effects, degraded WebGL, screens with
different scale factors, and actual local-model and overlay interactions.
