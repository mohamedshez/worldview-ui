import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();

const candidates = [
  path.join(projectRoot, 'node_modules', 'cesium', 'Build', 'Cesium'),
  path.join(projectRoot, 'node_modules', '@cesium', 'engine', 'Build', 'Cesium'),
];

const sourceRoot = candidates.find((p) => fs.existsSync(p));
if (!sourceRoot) {
  console.warn('[copy-cesium-assets] Cesium build assets not found; skipping copy.');
  process.exit(0);
}

const destRoot = path.join(projectRoot, 'public', 'cesium');
const folders = ['Assets', 'Workers', 'ThirdParty', 'Widgets'];

fs.mkdirSync(destRoot, { recursive: true });

for (const folder of folders) {
  const src = path.join(sourceRoot, folder);
  const dst = path.join(destRoot, folder);
  if (!fs.existsSync(src)) continue;
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
}

console.log(`[copy-cesium-assets] Copied Cesium static assets from ${sourceRoot} to ${destRoot}`);

