# Character Engine V2

## Architecture
- Preserve the existing Pip/Bolt/Nova character definitions, overlay, memory, voice and AI routes.
- Use an independent opt-in transparent Electron window with a least-privilege preload and a dependency-free, articulated Canvas 2D rig.
- Import bounded versioned data-only character packs. Include original Bolt, Pip and Nova upgrades and a lightweight Byte preview based on the owner's approved design. Keep the full-fidelity 3D mesh as a separate future asset.
- Use bounded deterministic motion and explicit local interactions rather than continuous LLM calls. Desktop-only modules stay out of web/mobile.
- Add tests and documentation; defer interactive device verification until requested by the owner.

This branch is a development checkpoint, not a validated release.
