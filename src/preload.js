'use strict';

// Sandboxed preload: relative requires are unavailable inside a sandboxed
// renderer, so the channel list is inlined here. It MUST mirror
// src/ipc-channels.js; main.js independently registers handlers only for its
// own copy of the list, so a stray channel fails closed on both sides.

const { contextBridge, ipcRenderer } = require('electron');

const IPC_CHANNELS = [
  'state:get',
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
  'hardware:report',
  'provider:status',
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

  // Gate 2 agent surface. Mirrors RENDERER_CHANNELS in ipc-contract.js
  // exactly: six reads plus ONE narrow exception, notifications:ack
  // (blueprint 3j.4 option C, chosen by the user on 24 Nov 2026): an
  // id-only acknowledgement REQUEST the panel emits only from an explicit
  // per-record user gesture. The renderer performs no write itself; main
  // validates the id and stays authoritative. No main-only channel (run
  // start/step/resume/abort, approvals, grants, stop, persistence) may
  // ever be added here.
  // M5 slice 1: the proactive scheduler user surface (product channels,
  // NOT part of the Gate 2 agent contract).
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
  'workspace:rows',
  'workspace:indexSearch',
  'workspace:connectors',
  'workspace:connectorConnect',
  'workspace:connectorDisconnect',
  'workspace:connectorRevoke',
  'workspace:connectorReadmit',
  'workspace:connectorCredentialSet',
  'workspace:connectorCredentialRemove',
  'workspace:connectorCredentialAuthorize',
  'workspace:connectorCredentialRelock',
  'workspace:connectorRequests',
  'workspace:fileOutputRoot',
  'workspace:fileOutputRootSet',
  'workspace:connectorRequestResolve',
  // Real connector actions (27 Nov 2026 adapter batch): the action engine
  // and the OAuth setup helpers for adapters that run on a client the user
  // creates themselves.
  'workspace:connectorAction',
  'workspace:connectorOAuthAuthorizeUrl',
  'workspace:connectorOAuthExchange',
  'workspace:connectorCustomAdd',
  'workspace:connectorCustomRemove',
];

// Messages main may push to this window. Mirrors IPC_EVENTS in ipc-channels.js.
const IPC_EVENTS = ['character:presence', 'overlay:token', 'overlay:reset', 'update:state', 'ollama:pullProgress', 'ai:token'];

const api = {};
for (const channel of IPC_CHANNELS) {
  api[channel.replaceAll(':', '_')] = (...args) => ipcRenderer.invoke(channel, ...args);
}

// Listen to an allowlisted push event. Returns a function that stops listening.
// The callback receives only the payload, never the raw Electron event.
api.on = (channel, callback) => {
  if (!IPC_EVENTS.includes(channel) || typeof callback !== 'function') return () => {};
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('companiondesk', api);
