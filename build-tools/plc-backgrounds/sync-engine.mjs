#!/usr/bin/env node
/**
 * Copies the PokéTools background engine (MIT) into this client as one TypeScript namespace.
 *
 *   node build-tools/plc-backgrounds/sync-engine.mjs <poketools checkout>
 *
 * Code only moves from PokéTools into this client, never the other way. The engine's files import only each other, so
 * they concatenate into `PLCBackgroundEngine` in dependency order with their imports removed; the header records the
 * source commit and carries the MIT licence. Never edit the output by hand: change the engine in PokéTools and run
 * this again.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ORDER = ['types', 'color', 'raster', 'layout', 'figure', 'settle', 'effects', 'pattern', 'plate-source', 'compose', 'visibility'];
const OUT = 'play.pokemonshowdown.com/src/plc-background-engine.ts';

const repo = process.argv[2];
if (!repo) {
	console.error('usage: sync-engine.mjs <poketools checkout>');
	process.exit(1);
}
const dir = path.join(repo, 'src/lib/backgrounds/engine');
const listed = fs.readdirSync(dir).filter(f => f.endsWith('.ts') && f !== 'index.ts').map(f => f.slice(0, -3)).sort();
const missing = listed.filter(f => !ORDER.includes(f));
if (missing.length) {
	console.error(`engine files not in ORDER: ${missing.join(', ')}`);
	process.exit(1);
}

const commit = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const dirty = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', 'src/lib/backgrounds/engine', 'LICENSE'], { encoding: 'utf8' }).trim();
if (dirty) {
	console.error('the engine has uncommitted changes in the PokéTools checkout; commit them first');
	process.exit(1);
}
const licence = fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8').trim();

let body = '';
for (const name of ORDER) {
	let src = fs.readFileSync(path.join(dir, `${name}.ts`), 'utf8');
	src = src.replace(/^import\s[^;]*?\sfrom\s+'[^']+';\n/gms, '');
	if (/^import\s/m.test(src)) throw new Error(`${name}.ts: an import was not removed`);
	if (/^export\s+(\*|\{)/m.test(src)) throw new Error(`${name}.ts: re-exports are not supported`);
	body += `\n// ---- ${name}.ts ----\n\n` + src.trim().replace(/^(?=.)/gm, '\t') + '\n';
}

const header = `/**
 * PokéTools background engine, copied from nattiini45/poketools src/lib/backgrounds/engine
 * at ${commit} by build-tools/plc-backgrounds/sync-engine.mjs.
 * Do not edit: change the engine there and run the script again.
 *
${licence.split('\n').map(l => (` * ${l}`).trimEnd()).join('\n')}
 */
`;
fs.writeFileSync(OUT, `${header}\n/* eslint-disable */\nexport namespace PLCBackgroundEngine {${body}}\n`);
console.log(`wrote ${OUT} from ${commit}`);
