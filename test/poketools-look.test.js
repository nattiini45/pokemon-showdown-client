const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {describe, it} = require('node:test');

const GATE = ':root:where(:not([data-plc-look="classic"]:not(.plc-embed)))';
const themeCss = fs.readFileSync(
	path.resolve(__dirname, '../play.pokemonshowdown.com/style/poketools/theme.css'), 'utf8'
).replace(/\/\*[\s\S]*?\*\//g, '');
const headCustom = fs.readFileSync(path.resolve(__dirname, '../config/head-custom.html'), 'utf8');

/** Top-level comma split that ignores the commas inside :where(), :not() and the like. */
function splitSelectors(list) {
	const out = [];
	let depth = 0, start = 0;
	for (let i = 0; i < list.length; i++) {
		if (list[i] === '(') depth++;
		else if (list[i] === ')') depth--;
		else if (list[i] === ',' && !depth) { out.push(list.slice(start, i).trim()); start = i + 1; }
	}
	out.push(list.slice(start).trim());
	return out;
}

/** Every style rule of the sheet, including the ones nested in @media and @supports. */
function styleRules(css) {
	const rules = [];
	const re = /([^{}]+)\{([^{}]*)\}/g;
	let m;
	while ((m = re.exec(css))) {
		const prelude = m[1].replace(/^[\s\S]*?(@(media|supports)[^{]*\{)/, '').trim();
		if (prelude.startsWith('@font-face')) continue;
		rules.push({ selectors: splitSelectors(prelude), body: m[2] });
	}
	return rules;
}

function runHeadScript(storedPrefs, opts = {}) {
	const win = {};
	const script = /<script>([\s\S]*?)<\/script>/.exec(headCustom)[1];
	const attrs = {};
	const context = vm.createContext({
		localStorage: { getItem: key => {
			if (opts.storageThrows) throw new Error('SecurityError');
			return key === 'showdown_prefs' ? storedPrefs : null;
		} },
		document: { documentElement: {
			setAttribute: (k, v) => { attrs[k] = v; },
			removeAttribute: k => { delete attrs[k]; },
		} },
		location: { search: opts.search || '' },
		window: win,
		JSON,
	});
	win.parent = opts.framed ? {} : win;
	vm.runInContext(script, context);
	return attrs;
}

describe('PokéTools look switch', () => {
	it('gates every theme rule that sets a property behind the switch', () => {
		const ungated = [];
		for (const rule of styleRules(themeCss)) {
			const onlyTokens = rule.body.split(';').map(d => d.trim()).filter(Boolean).every(d => d.startsWith('--'));
			if (onlyTokens) continue;
			for (const selector of rule.selectors) if (!selector.includes(GATE)) ungated.push(selector);
		}
		assert.deepEqual(ungated, []);
	});

	it('matches Showdex CSS-module classes only at a class boundary', () => {
		// [class*="Button-module-container--"] would also hit BaseButton-module-container--, ToggleButton-module-container--, ...
		const loose = [...themeCss.matchAll(/\[class\*="([^"]*-module-[^"]*)"\]/g)]
			.map(m => m[1]).filter(name => !name.startsWith(' '));
		assert.deepEqual(loose, []);
	});

	it('reads the stored pref before the stylesheet link', () => {
		assert(headCustom.indexOf('<script>') >= 0);
		assert(headCustom.indexOf('<script>') < headCustom.indexOf('/style/poketools/theme.css'));
	});

	it('splices the theme into <head> of the client and the replay page, so it applies before first paint', () => {
		for (const page of ['index-new.html', 'plc-replay.html']) {
			const html = fs.readFileSync(path.resolve(__dirname, '../play.pokemonshowdown.com', page), 'utf8');
			const marker = html.indexOf('<!-- config/head-custom.html -->');
			assert(marker >= 0, `${page} has no head-custom marker`);
			assert(marker < html.indexOf('</head>'), `${page} splices head-custom.html after </head>`);
		}
	});

	it('keeps a client copy of the theme in <body>, after the sheets linkStyle() appends to <head>', () => {
		const html = fs.readFileSync(path.resolve(__dirname, '../play.pokemonshowdown.com/index-new.html'), 'utf8');
		assert(html.includes('document.head.appendChild(linkEl)'));
		assert(html.lastIndexOf('<!-- config/head-custom.html -->') > html.indexOf('<body>'));
	});

	it('marks the page Classic only when the pref says so', () => {
		assert.deepEqual(runHeadScript(JSON.stringify({ theme: 'dark', plclook: 'classic' })), { 'data-plc-look': 'classic' });
		assert.deepEqual(runHeadScript(JSON.stringify({ theme: 'dark' })), {});
		assert.deepEqual(runHeadScript(null), {});
		assert.deepEqual(runHeadScript('null'), {});
		assert.deepEqual(runHeadScript('{not json'), {});
		assert.deepEqual(runHeadScript(null, { storageThrows: true }), {});
	});

	it('keeps the PokéTools look in the replay embed that PokéTools match pages frame', () => {
		const classic = JSON.stringify({ plclook: 'classic' });
		assert.deepEqual(runHeadScript(classic, { search: '?battle=x&embed=1', framed: true }), {});
		assert.deepEqual(runHeadScript(classic, { search: '?battle=x&embed=1' }), { 'data-plc-look': 'classic' });
		assert.deepEqual(runHeadScript(classic, { search: '?battle=x', framed: true }), { 'data-plc-look': 'classic' });
		assert.deepEqual(runHeadScript(classic, { search: '?battle=x&embed=10', framed: true }), { 'data-plc-look': 'classic' });
	});
});
