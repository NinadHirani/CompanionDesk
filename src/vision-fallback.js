'use strict';

// Master Plan G4.5 — Vision Fallback (last resort after AX tree and DOM fail).
// Coordinate clicking ALWAYS requires explicit confirmation.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionVisionFallback = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  async function locateControlWithFallback({
    target,
    tryAccessibility = null,
    tryDom = null,
    tryVision = null,
  } = {}) {
    if (typeof tryAccessibility === 'function') {
      const ax = await tryAccessibility(target);
      if (ax && ax.ok) return { ok: true, method: 'accessibility', result: ax, requiresConfirmation: false };
    }
    if (typeof tryDom === 'function') {
      const dom = await tryDom(target);
      if (dom && dom.ok) return { ok: true, method: 'dom', result: dom, requiresConfirmation: false };
    }
    if (typeof tryVision !== 'function') {
      return { ok: false, reason: 'all_structured_paths_failed_and_no_vision' };
    }
    const vis = await tryVision(target);
    if (!vis || !vis.ok) return { ok: false, reason: 'vision_failed' };
    return {
      ok: true,
      method: 'vision_coordinates',
      coords: vis.coords,
      requiresConfirmation: true,
    };
  }

  return { locateControlWithFallback };
});
