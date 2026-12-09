import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const sharedOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
  alias: {
    '@shared': path.join(rootDir, 'src', 'shared'),
  },
  logLevel: 'info',
};

const targets = [
  {
    ...sharedOptions,
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    outfile: path.join(rootDir, 'dist-electron', 'main.cjs'),
  },
  {
    ...sharedOptions,
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    outfile: path.join(rootDir, 'dist-electron', 'preload.cjs'),
  },
];

async function run() {
  if (watch) {
    const contexts = await Promise.all(targets.map((opts) => esbuild.context(opts)));
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    console.log('[build-electron] Watching electron sources...');
  } else {
    await Promise.all(targets.map((opts) => esbuild.build(opts)));
    console.log('[build-electron] Build complete.');
  }
}

run().catch((err) => {
  console.error('[build-electron] Build failed:', err);
  process.exit(1);
});
