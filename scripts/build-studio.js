'use strict';
// Bundle the small shared interface independently from optional desktop WebGL.
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
function buildStudio(platform = 'renderer') {
  const dest = path.join(root, platform, 'vendor');
  fs.mkdirSync(dest, { recursive: true });
  require('esbuild').buildSync({
    absWorkingDir: root, entryPoints: ['ui/studio.js'], outfile: path.join(dest, 'studio.js'),
    platform: 'browser', target: 'chrome105', bundle: true, minify: true,
    format: 'iife', legalComments: 'external', define: { 'process.env.NODE_ENV': '"production"' },
  });
  const fonts = ['inter', 'newsreader'];
  for (const font of fonts) {
    fs.copyFileSync(path.join(root, 'node_modules/@fontsource-variable', font, 'files', font + '-latin-wght-normal.woff2'),
      path.join(dest, font + '.woff2'));
  }
  const notices = ['lucide', 'motion', 'motion-dom', 'motion-utils', 'framer-motion', ...fonts.map(f => '@fontsource-variable/' + f)].map(name => {
    const base = path.join(root, 'node_modules', name);
    const file = fs.readdirSync(base).find(f => /^license(\.|$)/i.test(f));
    return name + '\n' + fs.readFileSync(path.join(base, file), 'utf8');
  });
  fs.writeFileSync(path.join(dest, 'studio.LICENSES.txt'), notices.join('\n\n'));
}
module.exports = buildStudio;
if (require.main === module) buildStudio(process.argv[2]);
