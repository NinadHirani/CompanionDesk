# UI polish and accessibility (December 2026)

## Scope and implementation plan

CompanionDesk retains its Soft Blush design, local-first data/model boundaries
and existing desktop/web/Android capabilities. This pass translates the
applicable design checklist into small, testable changes rather than a redesign.

1. **Palette and hierarchy:** fix normal-text contrast in both themes, use
   dark text on the existing warm primary fill, give semantic errors their own
   foreground, and use a distinct focus/control border. Keep the color-token
   guard and use a subtle warm-tinted shadow.
2. **Layout and responsive sizing:** keep labels aligned in normal and active
   states, contain long names and text, wrap action groups before breaking
   labels, support safe areas, use modern viewport units with fallbacks, and
   give phone navigation two rows rather than a horizontally scrolling strip.
   On short/keyboard-sized viewports, put navigation in normal document flow.
3. **Accessibility and feedback:** retain keyboard focus rings and aria-current,
   increase small navigation and status text, make error toasts textual, and
   distinguish a missing model from a ready one. Use slashed-zero/tabular
   numerals for code and identifiers when supported by the system font.
4. **Motion:** retain the character's existing CSS transform/opacity animations
   and reduced-motion overrides. Keep its customizable avatar colors separate
   from readable activity text and fade the paused body as one SVG group.
   Do not add animations solely for decoration or claim a measured frame rate.
5. **Validation:** run palette/design-token/reduced-motion/unit regressions
   and a real Chromium layout smoke through the existing Electron dependency.

## Design decisions and exclusions

- Light/dark token pairs meet a 4.5:1 contrast target for normal text and 3:1
  for relevant focus/control boundaries; the token test checks the actual
  hex pairs. This is not an exhaustive WCAG audit.
- Custom companion names remain full accessible labels; the visual navigation
  label can ellipsize. Long code, paths, and approval payloads wrap without
  modifying their underlying text. Action buttons can wrap when genuinely
  constrained rather than hiding content.
- Metadata/social previews belong to a public marketing site, not the local
  assistant shell. No public site was added. There are no gradient-heavy or
  typographic quotation displays here; no decorative gradients or hanging
  quote rules are introduced solely to satisfy a checklist.
- No changed IPC channels, bridge permissions, storage, networking, dependencies,
  telemetry, provider routing, or account requirements.

## Validation and remaining device checks

Run the normal repository suite with `npm test`. The static
`tests/ui-polish.test.js` verifies contrast, viewport metadata, initial
navigation state, and the character's reduced-motion/readability contract.

The Linux CI layout smoke runs `scripts/ui-polish-smoke.js` in Electron
against inert copies of the actual desktop, web, and overlay HTML and CSS.
It deliberately strips application scripts from its synthetic fixture: it
measures layout without real application data, APIs, or model calls.
It checks both themes at desktop and phone-width viewports, including a
short landscape viewport; long user text, names, code and approval payloads;
button bounds, nav readability and focus; and toast placement. The normal
application smoke still runs separately.

Before public release, run a real Mac and Android device pass for keyboard
and orientation changes, system text scaling, display cutouts, actual
screen-reader announcements, live chat and approval workflows, and character
frame pacing under model inference. The layout smoke is not a replacement for
these device checks.
