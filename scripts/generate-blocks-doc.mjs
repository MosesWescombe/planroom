// Regenerate the block reference in each skill, the card block reference and each skill's loop rules, from the built
// shared sources.
// Run with `pnpm generate:blocks-doc`, which builds the server first.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCKS_DOCS } from '../dist/shared/blocksDoc.js';
import { LOOP_SKILLS, withLoopRules } from '../dist/shared/loopDoc.js';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
for (const { path, render } of BLOCKS_DOCS) {
    mkdirSync(dirname(`${repoRoot}${path}`), { recursive: true });
    writeFileSync(`${repoRoot}${path}`, render());
    console.log(`Wrote ${path}`);
}
for (const { path, kind } of LOOP_SKILLS) {
    const file = `${repoRoot}${path}`;
    writeFileSync(file, withLoopRules(readFileSync(file, 'utf8'), kind));
    console.log(`Wrote the loop rules in ${path}`);
}
