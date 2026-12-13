import { readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);

let failures = 0;

const EXCLUDED_DIRS = new Set(['node_modules', 'dist', 'build', '.git']);

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (entry.startsWith('.') || EXCLUDED_DIRS.has(entry)) continue;
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else {
      yield full;
    }
  }
}

const jsFiles = [...walk(ROOT)].filter(
  (f) => ['.js', '.mjs', '.cjs'].includes(extname(f))
);

console.log(`Validating ${jsFiles.length} JavaScript modules under ${ROOT}\n`);

const importable = [];
for (const file of jsFiles) {
  const rel = file.slice(ROOT.length + 1);

  // 1. Syntax check via node --check
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) {
    failures += 1;
    console.error(`[SYNTAX FAIL] ${rel}\n${check.stderr}`);
    continue;
  }

  // 2. ESM modules here are designed to be importable without side effects.
  //    Splitting a "scripting style" entry/DOM module set, we can dynamic-import
  //    them in Node to catch missing files and bad import specifiers.
  //    main.js is excluded here because it boots the app in the browser and
  //    touches the DOM.
  if (rel === 'src/main.js') {
    console.log(`[SKIP]        ${rel} (browser entry)`);
    continue;
  }
  importable.push(file);
}

for (const file of importable) {
  const rel = file.slice(ROOT.length + 1);
  try {
    if (rel.startsWith('src/')) {
      await import(require('url').pathToFileURL(file).href);
      console.log(`[IMPORT OK]   ${rel}`);
    } else {
      console.log(`[OK]          ${rel}`);
    }
  } catch (err) {
    failures += 1;
    console.error(`[IMPORT FAIL] ${rel}`);
    console.error(`  ${err.message}`);
  }
}

if (failures > 0) {
  console.error(`\n${failures} failure(s).`);
  process.exit(1);
}

console.log('\nAll modules valid: syntax OK and import graph resolves.');