'use strict';

// Install/docs reference preflight (lane 67au, 29 Nov 2026). Reads the
// install- and release-facing documents and validates that every reference
// they make resolves: every local markdown link target exists, every
// `npm run <script>` names a script in package.json, and every
// node/bash/python invocation of a repo script names a file that exists.
// Lane 67ax (29 Nov 2026) extends this to package.json's own script
// commands: a script that runs a file that does not exist, or `npm run`s
// a script package.json never defines, breaks the documented install path
// with no document to blame, so the scripts are validated the same way.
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

function run({ out }) {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const result = checkReferences({ files: DOC_FILES, root, scripts: pkg.scripts || {} });
  if (result.ok) {
    (out || console).log('doc references ok (' + DOC_FILES.length + ' files, ' + Object.keys(pkg.scripts || {}).length + ' scripts)');
    return 0;
  }
  (out || console).error('doc reference check failed (' + result.problems.length + ' problem' + (result.problems.length === 1 ? '' : 's') + '):');
  for (const p of result.problems) (out || console).error('  - ' + p);
  return 1;
}

module.exports = { checkReferences, collectRefs, DOC_FILES };

if (require.main === module) {
  process.exit(run({}));
}
