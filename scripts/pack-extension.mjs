#!/usr/bin/env node
/**
 * Pack extension/ into a shareable zip + copy INSTALL.md.
 * Usage: node scripts/pack-extension.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extDir = path.join(root, 'extension');
const outDir = path.join(root, 'release');
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const version = manifest.version || '0.0.0';
const zipName = `youtux-thinking-screen-${version}.zip`;
const zipPath = path.join(outDir, zipName);

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

const installSrc = path.join(root, 'INSTALL.md');
const installDst = path.join(extDir, 'INSTALL.md');
if (fs.existsSync(installSrc)) {
  fs.copyFileSync(installSrc, installDst);
}

try {
  execFileSync(
    'zip',
    ['-r', '-q', zipPath, '.', '-x', '*/.DS_Store', '.DS_Store', '_metadata/*', '_metadata/**'],
    { cwd: extDir, stdio: 'inherit' },
  );
} catch {
  // Fallback without zip binary: tar.gz
  const tarPath = zipPath.replace(/\.zip$/, '.tar.gz');
  if (fs.existsSync(tarPath)) fs.unlinkSync(tarPath);
  execFileSync(
    'tar',
    ['-czf', tarPath, '--exclude=_metadata', '--exclude=.DS_Store', '-C', extDir, '.'],
    { stdio: 'inherit' },
  );
  console.log(`Packed ${tarPath}`);
  process.exit(0);
} finally {
  if (fs.existsSync(installDst) && installDst !== installSrc) {
    // keep INSTALL.md inside extension for zip consumers
  }
}

console.log(`Packed ${zipPath}`);
console.log('Share that zip + tell friends to load the unzipped folder in chrome://extensions');
