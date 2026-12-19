'use strict';

// Helpers for the executor map the proposal run entry uses.
//
// lazyExecutor wraps a tool INSTANCE that main may rebuild at any time (for
// example the file-output tool when its folder changes). The instance is
// looked up when the plan is built, so a stale reference is never run, and a
// missing instance refuses the whole plan before any dialog is shown.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionPlannerExecutors = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function lazyExecutor(getTool) {
    if (typeof getTool !== 'function') throw new TypeError('lazyExecutor needs a getter');
    return function build() {
      const tool = getTool();
      if (!tool || typeof tool.execute !== 'function') throw new Error('executor_unavailable');
      return function run(args) { return tool.execute(args); };
    };
  }
  return { lazyExecutor };
});
