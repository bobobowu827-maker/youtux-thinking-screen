import { existsSync, rmSync, cpSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const distDir = resolve(root, 'dist');
const appDir = resolve(root, 'extension', 'app');

if (!existsSync(distDir)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

// Clean the previous packaged app but keep the directory itself.
if (existsSync(appDir)) {
  rmSync(appDir, { recursive: true, force: true });
}
mkdirSync(appDir, { recursive: true });

cpSync(distDir, appDir, { recursive: true, dereference: true });

console.log(`Packaged app into ${appDir}`);
