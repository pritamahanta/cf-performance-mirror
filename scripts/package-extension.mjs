import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const target = process.argv[2] ?? 'chrome';
if (target !== 'chrome' && target !== 'firefox') {
  throw new Error(`Unknown browser target: ${target}`);
}

const isFirefox = target === 'firefox';
const outDir = isFirefox ? 'dist-firefox' : 'dist';
const dist = path.join(root, outDir);
const sourceManifest = path.join(root, 'manifest.json');
const outputManifest = path.join(dist, 'manifest.json');

if (isFirefox) {
  const manifest = JSON.parse(await readFile(sourceManifest, 'utf8'));
  manifest.background = { scripts: [manifest.background.service_worker, 'timer-alerts.js'] };
  manifest.permissions = manifest.permissions.filter(permission => permission !== 'offscreen');
  manifest.permissions.push('notifications');
  manifest.optional_permissions = manifest.optional_permissions.filter(permission => permission !== 'notifications');
  if (manifest.optional_permissions.length === 0) delete manifest.optional_permissions;
  manifest.browser_specific_settings = {
    gecko: {
      id: 'cf-performance-mirror@pritamahanta',
      strict_min_version: '140.0',
      data_collection_permissions: {
        required: ['websiteContent', 'browsingActivity'],
      },
    },
  };
  await writeFile(outputManifest, `${JSON.stringify(manifest, null, 2)}\n`);
} else {
  await cp(sourceManifest, outputManifest);
}
await rm(path.join(dist, 'icons'), { recursive: true, force: true });
await mkdir(path.join(dist, 'icons'), { recursive: true });
await cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true });

console.log(`${isFirefox ? 'Firefox' : 'Chrome'} extension package prepared in ${outDir}/`);
