import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const entries = ['index.html', 'styles', 'src'];

for (const entry of entries) {
  cpSync(join(ROOT, entry), join(DIST, entry), { recursive: true });
}

console.log(`Built static deployment at ${DIST}`);
console.log('  index.html');
console.log('  styles/');
console.log('  src/');
