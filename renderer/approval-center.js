'use strict';

// Master Plan G1.3 UI — Approval Center Modal (textContent-only, accessible).
//
// Features:
//   - Focus trap (Tab / Shift+Tab stays inside dialog)
//   - Keyboard-only approve / reject (Escape rejects, buttons focusable)
//   - Restores focus to the previously focused element on close
//   - Tier badge (T0–T3), diff preview, and optional edit-before-approve fields

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionApprovalCenterUI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function mountApprovalModal({ doc, approval, onDecision } = {}) {
    if (!doc || !approval || typeof onDecision !== 'function') {
      throw new Error('mountApprovalModal requires doc, approval, and onDecision');
    }
    const previousFocus = doc.activeElement || null;

    const overlay = doc.createElement('div');
    overlay.className = 'cd-approval-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Approval required: ' + (approval.tool || 'action'));

    const card = doc.createElement('div');
    card.className = 'cd-approval-card';

    const header = doc.createElement('div');
    header.className = 'cd-approval-header';

    const badge = doc.createElement('span');
    badge.className = 'cd-tier-badge cd-tier-' + String(approval.tier || 'T2').toLowerCase();
    badge.textContent = (approval.tier || 'T2') + ' · ' + (approval.tierLabel || 'Approval');

    const title = doc.createElement('h2');
    title.textContent = approval.summary || ('Approve ' + approval.tool);

    header.appendChild(badge);
    header.appendChild(title);
    card.appendChild(header);

    const fieldInputs = {};
    const editable = Array.isArray(approval.editableFields) ? approval.editableFields : [];
    const payload = approval.approvedPayload || approval.originalPayload || {};

    if (editable.length > 0) {
      const form = doc.createElement('div');
      form.className = 'cd-approval-fields';
      for (const field of editable) {
        const label = doc.createElement('label');
        label.textContent = field;
        const input = field === 'body' || field === 'text' || field === 'description'
          ? doc.createElement('textarea')
          : doc.createElement('input');
        input.value = payload[field] === undefined || payload[field] === null ? '' : String(payload[field]);
        input.setAttribute('aria-label', field);
        fieldInputs[field] = input;
        label.appendChild(input);
        form.appendChild(label);
      }
      card.appendChild(form);
    } else {
      const pre = doc.createElement('pre');
      pre.className = 'cd-approval-payload';
      pre.textContent = JSON.stringify(payload, null, 2);
      card.appendChild(pre);
    }

    const actions = doc.createElement('div');
    actions.className = 'cd-approval-actions';

    const rejectBtn = doc.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'cd-btn-reject';
    rejectBtn.textContent = 'Reject (Esc)';

    const approveBtn = doc.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'cd-btn-approve';
    approveBtn.textContent = 'Approve once';

    actions.appendChild(rejectBtn);
    actions.appendChild(approveBtn);
    card.appendChild(actions);
    overlay.appendChild(card);

    function collectEdited() {
      if (editable.length === 0) return null;
      const out = {};
      for (const f of editable) out[f] = fieldInputs[f].value;
      return out;
    }

    function cleanup() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
        onDecision({ approved: false, editedPayload: null, userInitiated: true });
        return;
      }
      if (e.key === 'Tab') {
        const focusable = [rejectBtn, approveBtn];
        const idx = focusable.indexOf(doc.activeElement);
        if (e.shiftKey && idx === 0) {
          e.preventDefault();
          focusable[focusable.length - 1].focus();
        } else if (!e.shiftKey && idx === focusable.length - 1) {
          e.preventDefault();
          focusable[0].focus();
        }
      }
    }

    overlay.addEventListener('keydown', handleKeyDown);
    rejectBtn.addEventListener('click', () => {
      cleanup();
      onDecision({ approved: false, editedPayload: null, userInitiated: true });
    });
    approveBtn.addEventListener('click', () => {
      const edited = collectEdited();
      cleanup();
      onDecision({ approved: true, editedPayload: edited, userInitiated: true });
    });

    if (doc.body && typeof doc.body.appendChild === 'function') {
      doc.body.appendChild(overlay);
    }
    if (typeof approveBtn.focus === 'function') approveBtn.focus();

    return { overlay, approveBtn, rejectBtn, fieldInputs, close: cleanup };
  }

  return { mountApprovalModal };
});
