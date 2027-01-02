'use strict';

// Install/docs reference preflight (lane 67au, 29 Nov 2026). Reads the
// install- and release-facing documents and validates that every reference
// they make resolves: every local markdown link target exists, every
// `npm run <script>` names a script in package.json, and every
// node/bash/python invocation of a repo script names a file that exists.
// Lane 67ax (29 Nov 2026) extends this to package.json's own script
// commands: a script that runs a file that does not exist, or chains a
// script package.json never defines, breaks the documented install path
// with no document to blame, so the scripts are validated the same way.
// Lane 67ay (29 Nov 2026) extends it to the electron-builder config: the
// icon and packaged-in file paths the platform builds read must exist,
// or dist breaks at packaging time with no document to blame.
// Lane 67az (29 Nov 2026) extends it to the CI workflow files: a workflow
// step that runs a script package.json never defines, or invokes a repo
// script that no longer exists, breaks CI on the next push with nothing
// in the preflight to catch it first.
// Lane 67ba (29 Nov 2026) extends it to the web build script: its
// hard-coded copy list assembles the browser bundle from renderer, src
// and prompts files, and a renamed file breaks `bash scripts/build-web.sh`
// and the CI step that runs it. Paths under web/ (build output) and
// node_modules/ (installed dependencies) are skipped by design.
// Lane 67bb (29 Nov 2026) extends it to the web-wrap module list: a
// wrapped src file that no longer exists, a require key pointing at a
// module that is neither wrapped nor copied into web/core, and a module
// both wrapped and separately copied all drift the bundle silently.
// Lane 67bc (29 Nov 2026) extends it to what the repo's own scripts
// import: a scripts/*.js file that requires an npm package package.json
// never declares passes locally and fails CI's fresh install.
// Nothing here builds, signs, publishes or distributes anything; it reads
// files and reports, so a renamed script or moved doc cannot silently
// break the documented install path before a release.

const fs = require('fs');
const path = require('path');

const DOC_FILES = [
  'README.md',
  'CHANGELOG.md',
].concat(fs.existsSync(path.join(__dirname, '..', 'docs'))
  ? fs.readdirSync(path.join(__dirname, '..', 'docs')).filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f)
  : []);

const MD_LINK = /\]\(([^)#\s]+)(?:#[^)]*)?\)/g;
const NPM_RUN = /\bnpm run ([A-Za-z][\w:-]*)/g;
const NPM_BUILTIN = /\bnpm (test|start)\b/g;
const REPO_SCRIPT = /\b(?:node|bash|python3?) ((?:scripts|experiments)\/[\w./-]+\.(?:js|sh|py))/g;

function collectRefs(text) {
  const mdLinks = [];
  const npmRuns = [];
  const repoScripts = [];
  for (const m of text.matchAll(MD_LINK)) mdLinks.push(m[1]);
  for (const m of text.matchAll(NPM_RUN)) npmRuns.push(m[1]);
  for (const m of text.matchAll(NPM_BUILTIN)) npmRuns.push(m[1]);
  for (const m of text.matchAll(REPO_SCRIPT)) repoScripts.push(m[1]);
  return { mdLinks, npmRuns, repoScripts };
}

function checkReferences({ files, root, scripts }) {
  const problems = [];
  // Lane 67ax: package.json script targets. A command run by a script must
  // name a file that exists, unless it carries a shell glob (node --test
  // tests/*.test.js) or is a tool flag (electron ., electron-builder ...).
  // A script may also chain another script by name; that name must exist.
  const SCRIPT_CMD = /\b(?:node|bash|sh|python3?)\s+(\S+)/g;
  for (const [name, cmd] of Object.entries(scripts || {})) {
    for (const m of String(cmd).matchAll(SCRIPT_CMD)) {
      const target = m[1];
      if (target.includes('*')) continue;
      if (!/\.(?:js|mjs|cjs|sh|py)$/.test(target)) continue;
      if (!fs.existsSync(path.join(root, target))) {
        problems.push('package.json script "' + name + '" runs "' + target + '", which does not exist');
      }
    }
    for (const m of String(cmd).matchAll(NPM_RUN)) {
      const dep = m[1];
      if (!Object.prototype.hasOwnProperty.call(scripts, dep)) {
        problems.push('package.json script "' + name + '" runs "npm run ' + dep + '", which package.json does not define');
      }
    }
  }
  for (const rel of files) {
    const abs = path.join(root, rel);
    let text;
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      problems.push(rel + ' itself is missing (' + e.code + ')');
      continue;
    }
    const refs = collectRefs(text);
    for (const link of refs.mdLinks) {
      if (/^(https?:|mailto:)/i.test(link)) continue;
      const target = path.normalize(path.join(path.dirname(rel), decodeURI(link)));
      if (!fs.existsSync(path.join(root, target))) {
        problems.push(rel + ' links to "' + link + '", which does not exist');
      }
    }
    for (const s of refs.npmRuns) {
      if (s === 'test' || s === 'start') continue;
      if (!Object.prototype.hasOwnProperty.call(scripts || {}, s)) {
        problems.push(rel + ' documents "npm run ' + s + '", which package.json does not define');
      }
    }
    for (const s of refs.repoScripts) {
      if (!fs.existsSync(path.join(root, s))) {
        problems.push(rel + ' documents "' + s + '", which does not exist');
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

const WORKFLOW_FILES = fs.existsSync(path.join(__dirname, '..', '.github', 'workflows'))
  ? fs.readdirSync(path.join(__dirname, '..', '.github', 'workflows'))
      .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
      .map((f) => '.github/workflows/' + f)
  : [];

const BUILD_SCRIPT = 'scripts/build-web.sh';
const BUILD_SCRIPT_REF = /(?:^|[\s"'])(?:renderer|src|prompts|scripts)\/[\w./-]+\.(?:js|css|md|sh|wasm|mjs|json)\b/g;
const BUILD_SCRIPT_RUN = /\b(?:node|bash|sh|python3?)\s+$/;

function checkBuildScript({ root, scriptPath }) {
  const rel = scriptPath || BUILD_SCRIPT;
  const abs = path.join(root, rel);
  const problems = [];
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    // A repo without the script has nothing to validate here; the
    // package.json script-target check (67ax) already covers its absence.
    return { ok: true, problems: [] };
  }
  // Join backslash continuations so a multi-line cp list reads as one line.
  const logical = text.replace(/\\\n/g, ' ');
  for (const line of logical.split('\n')) {
    for (const m of line.matchAll(BUILD_SCRIPT_REF)) {
      const ref = m[0].replace(/^[\s"']+/, '');
      if (ref.includes('*')) continue;
      if (fs.existsSync(path.join(root, ref))) continue;
      // The verb follows the command word, which sits just before the
      // reference once the leading separator is accounted for.
      const head = line.slice(0, m.index + m[0].length - ref.length);
      const verb = BUILD_SCRIPT_RUN.test(head) ? 'runs' : 'copies';
      problems.push(rel + ' ' + verb + ' "' + ref + '", which does not exist');
    }
  }
  return { ok: problems.length === 0, problems };
}

const WRAP_SCRIPT = 'scripts/web-wrap.js';
const WRAP_SRC = /src:\s*'([^']+)'/g;
const WRAP_REQUIRES = /'(\.\/[\w.-]+)':\s*'/g;
const PATH_SPLIT = /(?:^|\s)src\/([\w./-]+\.js)(?=\s|$)/g;

function webCoreCopies({ root, buildScriptPath }) {
  const rel = buildScriptPath || BUILD_SCRIPT;
  const copied = new Set();
  let text;
  try {
    text = fs.readFileSync(path.join(root, rel), 'utf8');
  } catch (e) {
    return copied;
  }
  const logical = text.replace(/\\\n/g, ' ');
  for (const line of logical.split('\n')) {
    if (!/^\s*cp\s+/.test(line)) continue;
    const tokens = line.trim().split(/\s+/).slice(1);
    if (tokens.length < 2) continue;
    const dest = tokens[tokens.length - 1];
    if (!dest.startsWith('web/core')) continue;
    for (const token of tokens.slice(0, -1)) {
      const m = token.match(/^src\/(.+\.js)$/);
      if (m) copied.add('src/' + m[1]);
    }
  }
  return copied;
}

function checkWebWrap({ root, wrapScriptPath }) {
  const rel = wrapScriptPath || WRAP_SCRIPT;
  let text;
  try {
    text = fs.readFileSync(path.join(root, rel), 'utf8');
  } catch (e) {
    // A repo without the wrap script has nothing to validate here; the
    // web build reference check (67ba) already covers its invocation.
    return { ok: true, problems: [] };
  }
  const copied = webCoreCopies({ root });
  const problems = [];
  const wrapped = new Set();
  for (const m of text.matchAll(WRAP_SRC)) {
    const src = m[1];
    wrapped.add(src);
    if (!fs.existsSync(path.join(root, src))) {
      problems.push(rel + ' wraps "' + src + '", which does not exist');
      continue;
    }
    if (copied.has(src)) {
      problems.push(rel + ' and ' + (BUILD_SCRIPT) + ' both ship "' + src + '" into web/core');
    }
  }
  for (const m of text.matchAll(WRAP_REQUIRES)) {
    const key = m[1];
    const candidate = 'src/' + key.slice(2) + '.js';
    if (wrapped.has(candidate) || copied.has(candidate)) continue;
    if (fs.existsSync(path.join(root, candidate)) && copied.has(candidate)) continue;
    problems.push(rel + ' requires "' + key + '", which is neither wrapped nor copied into web/core');
  }
  return { ok: problems.length === 0, problems };
}

const SCRIPTS_DIR = 'scripts';
const REQUIRE_CALL = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

function checkScriptDeps({ root, scriptsDir }) {
  const rel = scriptsDir || SCRIPTS_DIR;
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch (e) {
    // Without a package.json there is no declaration baseline to check
    // against; the package.json script-target check (67ax) covers it.
    return { ok: true, problems: [] };
  }
  const declared = new Set(Object.keys(Object.assign({}, pkg.dependencies, pkg.devDependencies)));
  const nodeModule = require('module');
  const builtin = new Set(nodeModule.builtinModules);
  const abs = path.join(root, rel);
  let files;
  try {
    files = fs.readdirSync(abs).filter((f) => f.endsWith('.js')).sort();
  } catch (e) {
    return { ok: true, problems: [] };
  }
  const problems = [];
  for (const file of files) {
    const relPath = rel + '/' + file;
    const text = fs.readFileSync(path.join(abs, file), 'utf8');
    for (const m of text.matchAll(REQUIRE_CALL)) {
      const name = m[1];
      if (name.startsWith('.') || name.startsWith('/')) continue;
      const bare = name.startsWith('node:') ? name.slice(5) : name;
      // Some builtins (such as node:sqlite) require the node: prefix.
      // Preserve the full identifier when consulting the runtime registry.
      if (builtin.has(name) || builtin.has(bare) || (typeof nodeModule.isBuiltin === 'function' && nodeModule.isBuiltin(name))) continue;
      if (declared.has(name)) continue;
      problems.push(relPath + ' requires "' + name + '", which package.json does not declare');
    }
  }
  return { ok: problems.length === 0, problems };
}

function checkWorkflows({ files, root, scripts }) {
  const problems = [];
  for (const rel of files || []) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch (e) {
      problems.push(rel + ' itself is missing (' + e.code + ')');
      continue;
    }
    const refs = collectRefs(text);
    for (const name of refs.npmRuns) {
      if (name === 'test' || name === 'start') continue;
      if (!Object.prototype.hasOwnProperty.call(scripts || {}, name)) {
        problems.push(rel + ' runs "npm run ' + name + '", which package.json does not define');
      }
    }
    for (const target of refs.repoScripts) {
      if (!fs.existsSync(path.join(root, target))) {
        problems.push(rel + ' runs "' + target + '", which does not exist');
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

function checkBuildConfig({ build, root }) {
  const problems = [];
  if (!build || typeof build !== 'object') return { ok: true, problems };
  const exists = (p) => fs.existsSync(path.join(root, p));
  const isPlainFile = (p) => typeof p === 'string' && p.length > 0 && !/[*?!]/.test(p) && !p.startsWith('/');
  for (const platform of ['mac', 'linux', 'win']) {
    const icon = build[platform] && build[platform].icon;
    if (isPlainFile(icon) && !exists(icon)) {
      problems.push('"' + icon + '" (' + platform + ' icon) does not exist');
    }
  }
  const buildResources = build.directories && build.directories.buildResources;
  if (isPlainFile(buildResources) && !exists(buildResources)) {
    problems.push('"' + buildResources + '" (directories.buildResources) does not exist');
  }
  for (const entry of Array.isArray(build.files) ? build.files : []) {
    if (isPlainFile(entry) && !exists(entry)) {
      // The native helpers are generated from checked-in sources. Clean
      // checkouts (especially Linux) cannot be expected to contain a compiled
      // macOS binary. Verify its exact source instead. The runtime already
      // treats an absent helper as unavailable. All other missing files fail.
      const nativeSources={
        'helpers/macos/companion-helper':'CompanionHelper.swift',
        'helpers/macos/window-geometry':'WindowGeometry.swift',
        'helpers/macos/character-speech':'CharacterSpeech.m',
      };
      if (Object.hasOwn(nativeSources,entry)) {
        const source = path.join(root, 'helpers/macos',nativeSources[entry]);
        try { if (fs.statSync(source).isFile()) continue; } catch (_) { /* report missing artifact below */ }
      }
      problems.push('packaged file "' + entry + '" does not exist');
    }
  }
  for (const key of ['extraResources', 'extraFiles']) {
    for (const entry of Array.isArray(build[key]) ? build[key] : []) {
      const p = typeof entry === 'string' ? entry : entry && entry.from;
      if (isPlainFile(p) && !exists(p)) {
        problems.push('packaged ' + key.slice(5).toLowerCase() + ' entry "' + p + '" does not exist');
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

function run({ out }) {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const result = checkReferences({ files: DOC_FILES, root, scripts: pkg.scripts || {} });
  const buildResult = checkBuildConfig({ root, build: pkg.build });
  result.problems.push.apply(result.problems, buildResult.problems);
  const workflowResult = checkWorkflows({ root, files: WORKFLOW_FILES, scripts: pkg.scripts || {} });
  result.problems.push.apply(result.problems, workflowResult.problems);
  const buildScriptResult = checkBuildScript({ root });
  result.problems.push.apply(result.problems, buildScriptResult.problems);
  const webWrapResult = checkWebWrap({ root });
  result.problems.push.apply(result.problems, webWrapResult.problems);
  const scriptDepsResult = checkScriptDeps({ root });
  result.problems.push.apply(result.problems, scriptDepsResult.problems);
  result.ok = result.problems.length === 0;
  if (result.ok) {
    (out || console).log('doc references ok (' + DOC_FILES.length + ' files, ' + Object.keys(pkg.scripts || {}).length + ' scripts, build config ok, ' + WORKFLOW_FILES.length + ' workflows, web build ok)');
    return 0;
  }
  (out || console).error('doc reference check failed (' + result.problems.length + ' problem' + (result.problems.length === 1 ? '' : 's') + '):');
  for (const p of result.problems) (out || console).error('  - ' + p);
  return 1;
}

module.exports = { checkReferences, checkBuildConfig, checkBuildScript, checkWebWrap, checkScriptDeps, checkWorkflows, collectRefs, DOC_FILES, WORKFLOW_FILES };

if (require.main === module) {
  process.exit(run({}));
}
