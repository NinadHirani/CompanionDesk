'use strict';
// Build-time only. Electron and Chromium consume a self-contained local IIFE;
// there is no CDN, dynamic dependency resolver or CSP relaxation in production.
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');

async function buildPresence() {
  require("./build-geometry")();
  require("./build-studio")();
  const dir = path.join(root, 'renderer', 'vendor');
  fs.mkdirSync(dir, { recursive: true });
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['ui/companion-presence.jsx'],
    outfile: path.join(dir, 'companion-presence.js'),
    bundle: true,
    minify: true,
    target: 'chrome120',
    platform: 'browser',
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'external',
    metafile: true,
    logLevel: 'warning',
  });
  // Keep full upstream notices for each package actually represented in the
  // bundle (in addition to esbuild's extracted inline legal comments).
  const packages = new Set();
  for (const input of Object.keys(result.metafile.inputs)) {
    const match = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  const licenses = [];
  for (const name of Array.from(packages).sort()) {
    const base = path.join(root, 'node_modules', name);
    const pkg = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'));
    const names = fs.readdirSync(base).filter(f => /^(license|licence|copying|notice)(\.|$)/i.test(f) && fs.statSync(path.join(base, f)).isFile());
    // Fiber's npm tarball omits its MIT file; vendor the upstream repo
    // notice explicitly for the pinned version.
    const notices = names.map(f => fs.readFileSync(path.join(base, f), 'utf8'));
    if (name === '@react-three/fiber' && pkg.version === '9.8.2' && !notices.length) {
      notices.push(fs.readFileSync(path.join(root, 'ui', 'licenses', 'react-three-fiber.LICENSE'), 'utf8'));
    }
    if (!notices.length) throw new Error('No bundled license notice found for ' + name);
    licenses.push(name + '@' + pkg.version + ' (' + (pkg.license || 'see notice') + ')\n' + notices.join('\n'));
  }
  fs.writeFileSync(path.join(dir, 'companion-presence.LICENSES.txt'), licenses.join('\n\n---\n\n'));
  const kb = Math.round(fs.statSync(path.join(dir, 'companion-presence.js')).size / 1024);
  console.log('Built optional local 3D companion (' + kb + ' KiB JS)');
}
// Also used as electron-builder's beforePack hook (all release paths).
module.exports = buildPresence;
if (require.main === module) buildPresence().catch(error => { console.error(error); process.exitCode = 1; });
