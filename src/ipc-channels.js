'use strict';

// Single source of truth for what the renderer may ask the main process to do.
// main.js registers handlers for exactly this list; anything else is refused.
// src/preload.js mirrors this list inline (sandboxed preloads cannot require
// local modules), so keep the two in sync when you add a channel.

const IPC_CHANNELS = Object.freeze([
  'state:get',
  'hardware:report',
  'provider:status',
  'syllabus:import',
  'ai:ask',
  'ai:cancel',
  'ai:models',
  'chat:list',
  'chat:messages',
  'chat:new',
  'chat:rename',
  'chat:delete',
  'cloud:status',
  'cloud:setKey',
  'cloud:testKey',
  'cloud:removeKey',
  'brief:today',
  'assignment:setDone',
  'assignment:setCategory',
  'settings:get',
  'settings:save',
  'character:get',
  'character:save',
  'memory:list',
  'memory:add',
  'memory:forget',
  'memory:suggest',
  'memory:decide',
  'memory:items',
  'memory:mark',
  'memory:persist',
  'memory:search',
  'memory:paused',
  'memory:pause',
  'memory:clear',
  'memory:edit',
  'patterns:get',
  'activity:clear',
  'onboarding:get',
  'onboarding:answer',
  'onboarding:complete',
  'deadline:add',
  'deadline:remove',
  'deadline:edit',
  'course:add',
  'course:rename',
  'course:remove',
  'grades:get',
  'grades:setScore',
  'grades:setTarget',
  'calendar:import',
  'calendar:upcoming',
  'calendar:remove',
  'character:desktop',
  'overlay:ask',
  'overlay:show',
  'overlay:hide',
  'overlay:setHotkey',
  'overlay:status',
  'voice:status',
  'voice:transcribe',
  'voice:cancel',
  // M6 slice 4: wake word. Explicit user action only (wake:start carries
  // userInitiated from a direct control click); nothing autostarts.
  'wake:status',
  'wake:start',
  'wake:stop',
  'wake:pause',
  'wake:resume',
  'screen:status',
  'screen:windows',
  'screen:ask',
  'screen:start',
  'screen:stop',
  'screen:pause',
  'screen:resume',
  'screen:grant',
  'screen:session',
  'app:docs',
  'health:check',
  'runtime:status',
  'diagnostics:read',
  'diagnostics:clear',
  'diagnostics:report',
  'update:status',
  'update:check',
  'update:download',
  'update:install',
  'update:openReleases',
  'ollama:detect',
  'ollama:setupPlan',
  'ollama:openInstall',
  'ollama:diskCheck',
  'ollama:pullStart',
  'ollama:pullCancel',

  // Gate 2 agent surface (ipc-contract.js RENDERER_CHANNELS): six reads
  // plus ONE narrow exception, notifications:ack (blueprint 3j.4 option C,
  // the user's decision of 24 Nov 2026): an id-only acknowledgement
  // REQUEST emitted only from an explicit per-record user gesture in the
  // panel. Main stays authoritative: it validates the id, performs the
  // transition through the persistence layer's durable audit guarantees,
  // and refuses everything else. Run start/step/resume/abort, approvals,
  // grants, stop and persistence stay main-only and are never listed here.
  // M5 slice 1: the proactive scheduler's USER surface. These are product
  // channels like settings:*, driven by explicit user gestures in the UI;
  // they are NOT part of the Gate 2 agent contract (ipc-contract.js
  // RENDERER_CHANNELS stays read-only) and the agent registry never sees
  // the scheduler. "Proactive actions run only on schedules the user set"
  // is enforced by that split: no agent path can create, pause or fire one.
  'schedules:create',
  'schedules:list',
  'schedules:pause',
  'schedules:resume',
  'schedules:cancel',
  'schedules:update',
  // Operator-core G1.1: proposal-only planner (product channel, read-only
  // display data; cannot start, approve or advance a run).
  'planner:propose',
  'planner:requestRun',
  'planner:status',
  // CompanionDesk 2.0 Operator Control Center surface
  'operator:overview',
  'operator:listApps',
  'operator:launchApp',
  'operator:killSwitch',
  'operator:approvalDecide',
  'operator:filesSetRoot',
  'operator:filesSearch',
  'operator:filesPreview',
  'operator:filesApply',
  'operator:filesUndo',
  'operator:webSearch',
  'operator:shieldScan',
  'operator:scheduleCreate',
  'operator:schedulePause',
  'operator:nativeApp',
  'operator:vaultSetup',
  'operator:vaultUnlock',
  'operator:vaultLock',
  'operator:vaultSetCred',
  'operator:vaultWipe',
  'operator:syncPair',
  'operator:syncRevoke',
  'operator:briefingNow',
  'operator:timelineResolve',
  'operator:steerRevise',
  // Intelligence & Context Awareness surface
  'context:snapshot',
  'context:toggle',
  'context:recall',
  'context:classifyIntent',
  'context:suggestions',
  'context:dismissSuggestion',
  // Long-Term Memory & Personalisation surface
  'ltm:list',
  'ltm:save',
  'ltm:edit',
  'ltm:delete',
  'ltm:undo',
  'ltm:dedupe',
  'ltm:search',
  // Zero-config compulsory first-run setup gate
  'setup:check',
  'setup:install',
  'setup:openPermission',
  'setup:restart',
  'setup:quit',

  'status:get',
  'runs:get',
  'audit:read',
  'providers:get',
  'notifications:read',
  'reminders:read',
  'notifications:ack',

  // Gate 3/8 workspace surface (approved 26 Nov 2026): the workspace
  // views' rows plus the connector catalog's lifecycle controls. The rows
  // channel is read-only; every connector action is main-built
  // userInitiated from an explicit renderer click and the policy core
  // still refuses anything lacking it. No auto-connect, no auto-exposure.
  'workspace:rows',
  'workspace:indexSearch',
  'workspace:connectors',
  'workspace:connectorConnect',
  'workspace:connectorDisconnect',
  'workspace:connectorRevoke',
  'workspace:connectorReadmit',
  // Gate 2 credential step (27 Nov 2026): the user's own credential entry
  // for a connector. The secret goes straight into the OS credential vault
  // in main; the renderer only gets an ok/reason and hasCredential answer,
  // never the stored material.
  'workspace:connectorCredentialSet',
  'workspace:connectorCredentialRemove',
  'workspace:connectorCredentialAuthorize',
  'workspace:connectorCredentialRelock',
  // Gate 2 AI-access connector flow (27 Nov 2026): the request center's
  // user surface. list is read-only; resolve is main-built userInitiated
  // from an explicit renderer click, and approval runs the SAME explicit
  // connect gate as the user's own pick.
  'workspace:connectorRequests',
  'workspace:fileOutputRoot',
  'workspace:fileOutputRootSet',
  'workspace:connectorRequestResolve',
  // Custom connectors (27 Nov 2026, Ninad's marketplace instruction): the
  // user may add a connector for an app/website that is not in the built-in
  // catalog. add is an explicit renderer gesture (main builds
  // userInitiated) and the policy core validates the auth-type allowlist,
  // the https-only URL rules and the exact scopes; remove is refused while
  // connected. Nothing here activates a real integration: custom entries
  // carry an honest not-implemented label and authorizeCall refuses them.
  // Real connector actions (27 Nov 2026 adapter batch): the action engine
  // and the OAuth setup helpers for adapters that run on a client the user
  // creates themselves.
  'workspace:connectorAction',
  'workspace:connectorOAuthAuthorizeUrl',
  'workspace:connectorOAuthExchange',
  'workspace:connectorCustomAdd',
  'workspace:connectorCustomRemove',
]);

// Messages main may PUSH to a window (streaming tokens and the like). The
// renderer can only listen to these; the preload mirrors this list inline.
const IPC_EVENTS = Object.freeze(['character:presence', 'overlay:token', 'overlay:reset', 'update:state', 'ollama:pullProgress', 'ai:token']);

function isAllowed(channel) {
  return IPC_CHANNELS.includes(channel);
}

module.exports = { IPC_CHANNELS, IPC_EVENTS, isAllowed };
