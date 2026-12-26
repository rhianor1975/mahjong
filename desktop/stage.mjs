// Gathers the files the app shows: the game's own web/ and engine/ folders, unchanged, in dist/.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
rmSync(here('dist'), { recursive: true, force: true });
for (const folder of ['web', 'engine']) cpSync(here(`../${folder}`), here(`dist/${folder}`), { recursive: true });
