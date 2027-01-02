# Character Engine V2

## Architecture
- Preserve the existing Pip/Bolt/Nova character definitions, overlay, memory, voice and AI routes.
- Use an independent opt-in transparent Electron window with a least-privilege preload and a dependency-free, articulated Canvas 2D rig.
- Import bounded versioned data-only character packs. Include original Bolt, Pip and Nova upgrades and a lightweight Byte preview based on the owner's approved design. Keep the full-fidelity 3D mesh as a separate future asset.
- Use bounded deterministic motion and explicit local interactions rather than continuous LLM calls. Desktop-only modules stay out of web/mobile.
- Add tests and documentation; defer interactive device verification until requested by the owner.

This branch is a development checkpoint, not a validated release.

## Use
1. Launch CompanionDesk as before. The character window is **off by default**. Open the existing quick overlay with Cmd/Ctrl+Shift+Space (or the configured shortcut), then select **Show character**.
2. Click the character (or Chat) to open the real streaming conversation. Existing local AI/model, explicit microphone, screen choice and read-aloud permissions are unchanged. Drag the character across displays and release to set its preferred floor position.
3. Right-click, use the character menu, or open its tray icon. Select a pack, size, roam, jump, rest, an app-window perch, a display, sleep delay, pause motion, reduced motion, floating, focus mode, app-start visibility, hide or disable. Roaming is opt-in; no background LLM loop.
4. Character settings are saved locally. Disable closes the character and tray and turns app-start visibility off. Existing overlay still works. Startup here means **when CompanionDesk is opened**, not OS login.

## Asset format
See `src/character-pack-builtins.js` for complete examples. Each JSON file contains version 1, a lowercase id, name, author, license, personality, six hex palette colors (primary/accent/ink/light/glow/shade), face mode (mouth, mouthless or none), voice (system), parts and optional state-to-clip mapping. Parts use bounded ellipse, rounded rectangle or polygon geometry on named articulated joints; their order defines layering. Files are limited to 128 KiB; no scripts, SVG markup, external files, arbitrary URLs, or network dependencies. One custom pack is persisted at a time. Personality metadata is descriptive and not a trusted system instruction: the existing CompanionDesk identity, memory and permissions remain authoritative. OS speech boundary events drive a mouth pulse where available; otherwise a speaking animation is used. Byte is only an original 2D preview, not a production-ready Unknown Developer asset.

## Platform, scope and privacy
Canvas 2D plus Electron's own APIs were selected over PixiJS, skeletal runtimes and Three.js to avoid extra dependencies/renderer resources. The built-in clips are articulated procedural animation, not arbitrary keyframed 3D animation. Native bounds use display work areas in device-independent pixels; HiDPI canvas is capped at 2x backing resolution. Window avoidance and perching cover CompanionDesk-owned windows only. Fullscreen suppression covers known app windows; third-party fullscreen and OS-wide window avoidance require supported permission-aware OS integrations, not silent capture. On macOS the character does not join full-screen Spaces; Windows/Linux compositor behavior and transparency vary. Tray control fallback is the existing overlay's Show character action. No screenshot or microphone access is granted to the character surface; only visible-character cursor position and system idle duration are consulted, not persisted. New reminder and approval labels contain no private content. Notification labels are suppressed while the character is already engaged. No guessed sentiment or fabricated emotional claims.

## Validation checklist (deferred by owner)
- Run `node --test tests/character-engine-v2.test.js` and `npm test`, including existing web/mobile bundle checks.
- On the MacBook Air M1, launch, record a genuine screen capture of visual appearance, chat with real local model, speech, drag, window edges, display changes, click-through, fullscreen, hide/restore, tray, reduced motion, privacy, and cleanup. Use macOS Activity Monitor or Instruments to measure idle/roaming CPU, GPU, memory and startup; compare against the same app without the character.
- Build with existing `npm run dist:mac` after physical validation; platform install tests for Windows and Linux follow. Record actual measurements, screenshots and recordings only after successful device verification.
- Targets (not measurements): no character renderer animation while hidden, approximately 15fps idle and 30fps active, zero additional LLM requests for animation, and no new production dependencies. This checkpoint does not claim a validated installable release.
