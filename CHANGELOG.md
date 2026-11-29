## 2026-11-29 - lane68aa: workspace Settings view wired (gates reopened)

- **Change:** The workspace Settings view is wired. Ninad reopened the m84-closed
  modules on 29 Nov ("all gates are open"), so `settings.js` may now own the view.
  `workspace-views.js` gains a fail-closed `settings` schema (fields key, value,
  default, kind; kind is boolean | number | text derived from the normalized
  value's own type) and the pure `settingsRows(normalized, defaults)` projection:
  one row per DEFAULTS key, keys outside DEFAULTS never render, hostile or
  exotic-prototype sources yield [], non-plain values are skipped never stringified.
  The catalog flips `settings` to wired; `main.js` supplies the provider from
  `P.getSettings(db)` + `Settings.DEFAULTS`.
- **Tests:** 4 new tests in tests/workspace-settings-view.test.js (catalog wired,
  shape skip discipline, projection round-trip incl. empty user_name value, fail
  closed on hostile inputs). Three stale pins updated: the unwired-view UI test now
  exercises the honest path through a simulated version drift; 2 catalog/rows pins
  reflect the reopening. Full suite 2034 pass / 0 fail; selftest PASS; audits ok.
