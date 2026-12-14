#!/usr/bin/env node
/**
 * Off-box static client artifact packager (Decision D1 / D3 / D4).
 *
 * Builds the full PokéTools Showdown client static root (`play.pokemonshowdown.com/`)
 * with build-time commit SHA injection and packs it into `dist/showdown-client-<sha>.tar.gz`
 * plus a `.sha256` file, ready to unpack into `/srv/showdown/client/releases/<sha>` on the VPS.
 *
 * Usage:
 *   node build-tools/package-artifact.mjs [--server-dir <path>] [--allow-dirty]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
process.chdir(ROOT);

const args = process.argv.slice(2);
const allowDirty = args.includes('--allow-dirty');
const serverDirIdx = args.indexOf('--server-dir');
const serverDirArg = serverDirIdx >= 0 ? args[serverDirIdx + 1] : null;

function run(cmd, cmdArgs, opts = {}) {
	execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', ...opts });
}

if (!allowDirty) {
	const dirty = execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' }).trim();
	if (dirty) {
		console.error('Refusing to package a dirty working tree (AGPLv3 commit attribution requires a clean commit).');
		console.error('Commit your changes first or pass --allow-dirty for local testing.\n' + dirty);
		process.exit(1);
	}
}

const fullSha = execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
const shortSha = fullSha.slice(0, 12);
console.log(`Packaging PokéTools Showdown client at commit ${fullSha}`);

// Ensure caches/pokemon-showdown exists for full data build
const cacheServerDir = path.join(ROOT, 'caches', 'pokemon-showdown');
fs.mkdirSync(path.join(ROOT, 'caches'), { recursive: true });
const sourceServerDir = serverDirArg
	? path.resolve(serverDirArg)
	: path.resolve(ROOT, '..', 'poketools-showdown-server');

if (!fs.existsSync(cacheServerDir)) {
	if (fs.existsSync(path.join(sourceServerDir, 'package.json'))) {
		console.log(`Copying local server checkout from ${sourceServerDir} to caches/pokemon-showdown...`);
		fs.cpSync(sourceServerDir, cacheServerDir, {
			recursive: true,
			filter: src => {
				const base = path.basename(src);
				return base !== '.git' && base !== 'logs';
			},
		});
	} else {
		console.log('Cloning smogon/pokemon-showdown into caches/pokemon-showdown...');
		run('git', ['clone', '--depth', '1', 'https://github.com/smogon/pokemon-showdown.git', cacheServerDir]);
		run('npm', ['ci', '--omit=dev'], { cwd: cacheServerDir });
	}
}

const origConfig = fs.readFileSync(path.join(ROOT, 'config', 'config.js'), 'utf8');
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plc-showdown-client-'));

try {
	// Build full data indexes, learnsets, commands, translations, and client bundles
	// (build-minidex is intentionally skipped per Decision D4: animated sprite dimensions
	// are hotlinked from play.pokemonshowdown.com alongside sprites).
	run(process.execPath, ['./build-tools/build-indexes', '--no-update']);
	run(process.execPath, ['./build-tools/build-learnsets']);
	run(process.execPath, ['./build-tools/build-commands']);
	run(process.execPath, ['./build-tools/update', 'full']);
	run('bash', ['./build-tools/showdex/build.sh']);

	const playDir = path.join(ROOT, 'play.pokemonshowdown.com');

	// Verify commit meta and Source link were injected into index.html
	const indexHtml = fs.readFileSync(path.join(playDir, 'index.html'), 'utf8');
	if (!indexHtml.includes(`content="${fullSha}"`)) {
		throw new Error(`Built index.html is missing plc-client-commit meta for ${fullSha}`);
	}
	const replayHtml = fs.readFileSync(path.join(playDir, 'replay.html'), 'utf8');
	if (!replayHtml.includes(`content="${fullSha}"`)) {
		throw new Error(`Built replay.html is missing plc-client-commit meta for ${fullSha}`);
	}
	if (!fs.existsSync(path.join(playDir, 'js', 'plc-replay.js'))) {
		throw new Error('Build is missing js/plc-replay.js (replay viewer)');
	}
	for (const minidex of ['pokedex-mini.js', 'pokedex-mini-bw.js']) {
		if (!indexHtml.includes(`src="https://play.pokemonshowdown.com/data/${minidex}"`)) {
			throw new Error(`Built index.html must load data/${minidex} from play.pokemonshowdown.com`);
		}
	}
	for (const file of ['main.js', 'LICENSE', 'SOURCE.txt']) {
		if (!fs.existsSync(path.join(playDir, 'showdex', file))) {
			throw new Error(`Showdex build is missing showdex/${file}`);
		}
	}

	// Copy static root files
	const rootFiles = [
		'index.html',
		'replay.html',
		'crossprotocol.html',
		'recoverteams.html',
		'favicon.ico',
		'favicon-notify.ico',
		'favicon-16.png',
		'favicon-32.png',
		'favicon-256.png',
		'apple-touch-icon.png',
		'iconbeta.png',
		'pokemonshowdown.png',
		'pokemonshowdownbeta.png',
		'pokemonshowdownbeta@2x.png',
		'malamarshowdown.png',
		'malamarshowdown@2x.png',
		'manifest.json',
		'robots.txt',
	];
	for (const file of rootFiles) {
		const src = path.join(playDir, file);
		if (fs.existsSync(src)) fs.copyFileSync(src, path.join(stageDir, file));
	}

	// Copy static directories
	for (const dir of ['js', 'data', 'style', 'fx', 'showdex']) {
		fs.cpSync(path.join(playDir, dir), path.join(stageDir, dir), { recursive: true });
	}

	// index-new.html loads /src/battle-log-misc.js directly
	fs.mkdirSync(path.join(stageDir, 'src'), { recursive: true });
	fs.copyFileSync(
		path.join(playDir, 'src', 'battle-log-misc.js'),
		path.join(stageDir, 'src', 'battle-log-misc.js')
	);

	// Dereference config/config.js (with build-time AUTOCONFIG & Config.sourceCommit)
	fs.mkdirSync(path.join(stageDir, 'config'), { recursive: true });
	fs.copyFileSync(
		path.join(ROOT, 'config', 'config.js'),
		path.join(stageDir, 'config', 'config.js')
	);
	for (const extraCfg of ['colors.json', 'coil.json']) {
		const src = path.join(ROOT, 'config', extraCfg);
		if (fs.existsSync(src)) {
			fs.copyFileSync(src, path.join(stageDir, 'config', extraCfg));
		} else if (extraCfg === 'colors.json') {
			fs.writeFileSync(path.join(stageDir, 'config', extraCfg), '{}\n', 'utf8');
		}
	}

	// Include LICENSE and commit marker in the release root
	fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(stageDir, 'LICENSE'));
	fs.writeFileSync(path.join(stageDir, 'COMMIT'), `${fullSha}\n`, 'utf8');

	const distDir = path.join(ROOT, 'dist');
	fs.mkdirSync(distDir, { recursive: true });
	const archiveName = `showdown-client-${shortSha}.tar.gz`;
	const archivePath = path.join(distDir, archiveName);

	run('tar', ['-czf', archivePath, '-C', stageDir, '.']);

	const sha256 = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
	fs.writeFileSync(`${archivePath}.sha256`, `${sha256}  ${archiveName}\n`, 'utf8');

	const sizeMb = (fs.statSync(archivePath).size / 1048576).toFixed(2);
	console.log(`\nArtifact created: dist/${archiveName} (${sizeMb} MB)`);
	console.log(`SHA-256: ${sha256}`);
} finally {
	fs.writeFileSync(path.join(ROOT, 'config', 'config.js'), origConfig, 'utf8');
	fs.rmSync(stageDir, { recursive: true, force: true });
}
