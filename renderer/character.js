'use strict';

// Lane 68bd (3 Dec 2026): the companion character's visible avatar.
//
// Renders the character Ninad asked for: a body that visibly moves with the
// companion's state, an always-readable activity line ("what it's doing"),
// and a talking state that can sync to speech output. Pixel ownership:
//   - The definition arrives already validated by src/character.js; this
//     renderer reads only what it can render and ignores anything else.
//   - One state at a time, driven from outside: setState() applies exactly
//     the animation contract STATE_ANIMATIONS names; an unknown state is
//     refused silently (the DOM holds the last legal state).
//   - No timers of its own: every motion is a CSS animation keyed by class,
//     so reduced-motion users get the static character, not a dead one.
//   - No microphone, no capture, no network, no storage here.
//
// Dual-mode UMD like db.js/speech-output.js so the web build can load it.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCharacter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STATES = ['idle', 'listening', 'thinking', 'speaking', 'working', 'paused', 'awaiting_approval', 'error'];

  function el(tag, cls) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  }

  function svgBody(def) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', def.name || 'Companion character');
    const p = def.palette && def.palette.primary ? def.palette.primary : '#2dd4bf';
    const a = def.palette && def.palette.accent ? def.palette.accent : '#0f766e';
    const body = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    body.setAttribute('class', 'cd-body');
    function node(tag, attrs, cls) {
      const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
      if (cls) n.setAttribute('class', cls);
      body.appendChild(n);
      return n;
    }
    const face = { fill: a };
    if (def.body === 'robot') {
      node('line', { x1: 50, y1: 8, x2: 50, y2: 20, stroke: a, 'stroke-width': 3 }, 'cd-antenna');
      node('circle', { cx: 50, cy: 7, r: 4, fill: a }, 'cd-antenna-tip');
      node('rect', { x: 22, y: 20, width: 56, height: 60, rx: 10, fill: p }, 'cd-body-main');
      node('rect', { x: 34, y: 36, width: 10, height: 12, rx: 3, fill: '#0b1220' }, 'cd-eye cd-eye-l');
      node('rect', { x: 56, y: 36, width: 10, height: 12, rx: 3, fill: '#0b1220' }, 'cd-eye cd-eye-r');
      node('rect', { x: 38, y: 58, width: 24, height: 7, rx: 3.5, fill: '#0b1220' }, 'cd-mouth');
    } else if (def.body === 'sprite') {
      node('polygon', { points: '50,12 84,50 50,88 16,50', fill: p }, 'cd-body-main');
      node('circle', { cx: 41, cy: 45, r: 5, fill: '#0b1220' }, 'cd-eye cd-eye-l');
      node('circle', { cx: 59, cy: 45, r: 5, fill: '#0b1220' }, 'cd-eye cd-eye-r');
      node('path', { d: 'M42 60 Q50 68 58 60', stroke: '#0b1220', 'stroke-width': 3, fill: 'none' }, 'cd-mouth');
    } else if (def.body === 'orb') {
      node('circle', { cx: 50, cy: 50, r: 36, fill: p, opacity: 0.95 }, 'cd-body-main');
      node('circle', { cx: 40, cy: 42, r: 5, fill: '#0b1220' }, 'cd-eye cd-eye-l');
      node('circle', { cx: 60, cy: 42, r: 5, fill: '#0b1220' }, 'cd-eye cd-eye-r');
    } else if (def.name === 'Pip' && p.toLowerCase() === '#2dd4bf' && a.toLowerCase() === '#0f766e') {
      // Reuse the existing CSS animation targets and mouth synchronization.
      node('path', { d:'M50 6V19', stroke:'#234744', 'stroke-width':3 });
      node('circle',{cx:50,cy:6,r:4.5,fill:'#ffb24d'});
      for(const x of [34,54]) node('rect',{x,y:79,width:14,height:15,rx:7,fill:'#e1eeee',stroke:'#aac7c6'});
      for(const x of [23,65]) node('rect',{x,y:59,width:12,height:22,rx:6,fill:p});
      node('rect',{x:32,y:50,width:36,height:35,rx:15,fill:'#e6f2f0',stroke:'#b2cfcb'});
      node('rect',{x:43,y:70,width:14,height:6,rx:3,fill:a});
      node('rect',{x:9,y:27,width:82,height:26,rx:11,fill:p});
      node('rect',{x:15,y:13,width:70,height:52,rx:23,fill:'#f8fffe',stroke:'#b2cfcb'},'cd-body-main');
      node('rect',{x:21,y:19,width:58,height:40,rx:18,fill:'#102b32'});
      for(const x of [35,59]) node('rect',{x,y:32,width:6,height:12,rx:3,fill:'#94ffe0'},'cd-eye');
      node('path',{d:'M46 44 Q50 49 54 44',stroke:'#94ffe0','stroke-width':2,fill:'none'},'cd-mouth');
      for(const x of [33,67]) node('ellipse',{cx:x,cy:46,rx:3,ry:1.3,fill:'#ffaf99'});
    } else {
      // blob (default)
      node('ellipse', { cx: 50, cy: 56, rx: 34, ry: 30, fill: p }, 'cd-body-main');
      node('circle', { cx: 40, cy: 48, r: 5.5, fill: '#0b1220' }, 'cd-eye cd-eye-l');
      node('circle', { cx: 60, cy: 48, r: 5.5, fill: '#0b1220' }, 'cd-eye cd-eye-r');
      node('ellipse', Object.assign({ cx: 50, cy: 64, rx: 8, ry: 4 }, face), 'cd-mouth');
    }
    // Thinking orbit dots + attention/pulse rings are shared across bodies.
    for (const cls of ['cd-orbit', 'cd-orbit cd-orbit-b', 'cd-ring']) {
      node('circle', { cx: 50, cy: 50, r: 46, fill: 'none', stroke: a, 'stroke-width': 2.5, opacity: 0 }, cls);
    }
    svg.appendChild(body);
    return svg;
  }

  // createCharacter(mount, def) -> controller. Renders once; setDef() may
  // re-render the body when the shape changes.
  function createCharacter(mount, def) {
    let current = def;
    const root = el('div', 'cd-character');
    applyDefClasses(root, current);
    const stage = el('div', 'cd-stage');
    stage.appendChild(svgBody(current));
    const label = el('div', 'cd-activity');
    label.setAttribute('role', 'status');
    label.setAttribute('aria-live', 'polite');
    if (!current.showActivity) label.setAttribute('hidden', '');
    root.appendChild(stage);
    root.appendChild(label);
    mount.appendChild(root);

    let state = 'idle';
    let talking = false;

    function setDef(next) {
      const bodyChanged = next.body !== current.body
        || JSON.stringify(next.palette) !== JSON.stringify(current.palette);
      current = next;
      applyDefClasses(root, current);
      if (bodyChanged) {
        stage.replaceChild(svgBody(current), stage.firstChild);
      }
      if (current.showActivity) label.removeAttribute('hidden');
      else label.setAttribute('hidden', '');
    }

    function setState(next) {
      if (STATES.indexOf(next) === -1) return false;
      state = next;
      for (const s of STATES) root.classList.remove('cd-state-' + s);
      root.classList.add('cd-state-' + next);
      return true;
    }

    function setActivity(title, detail) {
      if (!current.showActivity) return false;
      label.textContent = title ? String(title) + (detail ? ' — ' + detail : '') : '';
      label.classList.toggle('cd-activity-live', Boolean(title));
      return true;
    }

    function setTalking(on) {
      talking = Boolean(on);
      root.classList.toggle('cd-talking', talking);
      return talking;
    }

    return {
      setState,
      setActivity,
      setTalking,
      setDef,
      get state() { return state; },
      get talking() { return talking; },
      destroy() { root.remove(); },
    };
  }

  function applyDefClasses(root, def) {
    for (const s of ['small', 'medium', 'large']) root.classList.remove('cd-size-' + s);
    for (const a of ['gentle', 'bouncy', 'calm']) root.classList.remove('cd-anim-' + a);
    root.classList.add('cd-size-' + (def.size || 'medium'));
    root.classList.add('cd-anim-' + (def.animation || 'gentle'));
    root.style.setProperty('--cd-primary', (def.palette && def.palette.primary) || '#2dd4bf');
    root.style.setProperty('--cd-accent', (def.palette && def.palette.accent) || '#0f766e');
    const tempo = def.animation === 'bouncy' ? '0.8s' : def.animation === 'calm' ? '2.2s' : '1.4s';
    root.style.setProperty('--cd-tempo', tempo);
  }

  return { createCharacter, STATES };
});
