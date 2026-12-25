import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const pluginDir = path.join(rootDir, 'photoshop-plugin');
const webTargetDir = path.join(pluginDir, 'web');
const iconsDir = path.join(pluginDir, 'icons');

if (!fs.existsSync(distDir)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

fs.rmSync(webTargetDir, { recursive: true, force: true });
fs.mkdirSync(webTargetDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

fs.cpSync(distDir, webTargetDir, {
  recursive: true,
  filter: (src) => !src.includes(`${path.sep}assets${path.sep}aistudio`),
});

const iconSrc = path.join(rootDir, 'public', 'pwa-192x192.png');
if (fs.existsSync(iconSrc)) {
  fs.copyFileSync(iconSrc, path.join(iconsDir, 'icon.png'));
}

console.log('Synced dist/ -> photoshop-plugin/web/ (excluding aistudio attachments)');
