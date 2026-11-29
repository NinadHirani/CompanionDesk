'use strict';

// Where the overlay window goes. Pure maths on a display's work area (the
// screen minus menu bar and dock), so it is testable and never off-screen.

const DEFAULT_SIZE = Object.freeze({ width: 560, height: 420 });
const MARGIN = 16;

// Centered horizontally, a little below the top, like a launcher. The
// 240/160 floors keep the overlay usable on ordinary screens, but they never
// beat the module's own invariant: when the work area itself is smaller than
// a floor (plus margins), the window shrinks to fit and the bounds stay
// inside the work area. A malformed size falls back to the default instead
// of propagating NaN into the geometry.
function overlayBounds(workArea, size = DEFAULT_SIZE) {
  const s = size && typeof size === 'object' ? size : DEFAULT_SIZE;
  const wantW = Number.isFinite(s.width) ? s.width : DEFAULT_SIZE.width;
  const wantH = Number.isFinite(s.height) ? s.height : DEFAULT_SIZE.height;
  const fitW = workArea.width - MARGIN * 2;
  const fitH = workArea.height - MARGIN * 2;
  let width = fitW >= 240 ? Math.max(240, Math.min(wantW, fitW)) : Math.max(1, Math.min(wantW, fitW));
  let height = fitH >= 160 ? Math.max(160, Math.min(wantH, fitH)) : Math.max(1, Math.min(wantH, fitH));
  width = Math.round(width);
  height = Math.round(height);
  const x = Math.round(workArea.x + Math.max(0, (workArea.width - width) / 2));
  const y = Math.round(workArea.y + Math.max(0, Math.min(workArea.height * 0.14, workArea.height - height - MARGIN)));
  return { x, y, width, height };
}

module.exports = { overlayBounds, DEFAULT_SIZE };
