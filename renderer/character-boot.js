'use strict';

// Lane 68bd (3 Dec 2026): the overlay page's character driver.
//
// Wires the visible character into the floating companion WITHOUT touching
// overlay.js's flows: it observes DOM signals only (input focus, question
// sent, answer text arriving, the Read aloud control) and maps them to the
// character's animation contract. Nothing here records, captures, or asks
// the model anything.
//
// Default when nothing is saved: the 'Pip' preset renders, so the character
// exists out of the box; saving another definition (or none) changes it.
// That default is Ninad's 3 Dec request in action, not a settings change.

(function () {
  const CC = typeof window !== 'undefined' ? window.CompanionCharacter : null;
  const api = (typeof window !== 'undefined' && window.companiondesk) || {};
  const mount = document.getElementById('cd-character');
  if (!CC || !mount) return;

  const FALLBACK = {
    name: 'Pip',
    body: 'blob',
    palette: { primary: '#2dd4bf', accent: '#0f766e' },
    size: 'medium',
    animation: 'bouncy',
    personality: 'Cheerful and quick, celebrates small wins.',
    showActivity: true,
  };

  function boot(def) {
    const character = CC.createCharacter(mount, def);
    const input = document.getElementById('ov-input');
    const answer = document.getElementById('ov-answer');
    const readout = document.getElementById('ov-readout');
    const showActivity = def.showActivity !== false;

    function setState(state, label) {
      character.setState(state);
      if (showActivity) character.setActivity(label || '');
    }

    function phaseIdle() { character.setTalking(false); setState('idle', ''); }

    if (input) {
      input.addEventListener('focus', () => setState('listening', 'listening'));
      input.addEventListener('blur', phaseIdle);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim()) setState('thinking', 'thinking about your question');
      });
    }
    if (answer) {
      // The answer element goes from empty to filled while the model talks;
      // errors show the error state; emptied again returns to idle.
      const seen = new WeakSet();
      const obs = new MutationObserver(() => {
        const hasText = answer.textContent.trim().length > 0;
        if (hasText && answer.classList.contains('error')) {
          character.setTalking(false);
          setState('error', 'something went wrong');
        } else if (hasText && !seen.has(answer.firstChild)) {
          seen.add(answer.firstChild);
          setState('speaking', 'answering');
        } else if (!hasText) {
          phaseIdle();
        }
      });
      obs.observe(answer, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }
    if (readout) {
      // Follow overlay.js's real Read aloud / Stop label so failed starts,
      // manual stops, natural finishes, and Esc all turn talking off.
      const syncReadout = () => {
        const isReading = !readout.hidden && readout.textContent.trim() === 'Stop';
        character.setTalking(isReading);
        if (isReading) {
          if (showActivity) character.setActivity('reading aloud');
        } else if (showActivity && (!answer || !answer.classList.contains('error'))) {
          character.setActivity('');
        }
      };
      const readoutObs = new MutationObserver(syncReadout);
      readoutObs.observe(readout, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      readout.addEventListener('click', () => {
        if (typeof queueMicrotask === 'function') queueMicrotask(syncReadout);
        else syncReadout();
      });
    }
    phaseIdle();
    return character;
  }

  (async () => {
    let def = null;
    try {
      const got = await api.character_get();
      if (got && got.ok && got.character) def = got.character;
    } catch (e) {
      def = null; // no handler (web build): fall through to the default
    }
    boot(def || FALLBACK);
  })();
})();
