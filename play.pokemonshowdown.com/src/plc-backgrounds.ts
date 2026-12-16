/**
 * PLC-PATCH: PokéTools backgrounds (Options > Appearance > Background, PokéTools look only).
 *
 * The background covers the whole screen; the rooms sit on see-through plates over it (style/poketools/theme.css,
 * "backgrounds"). Kinds:
 * - off: today's ground;
 * - native: one of Showdown's four credited pieces, unedited, with its credit;
 * - halftone and pattern: the player's Pokémon drawn by the PokéTools background engine (plc-background-engine.ts,
 *   copied from PokéTools) from baked plates at `Config.plcBackgroundPlatesUrl`.
 *
 * A player signed in to PokéTools reads and saves the background through `/api/showdown/background` (credentialed,
 * cross-origin), so it is the same one their profile shows. Signed out, the choice is local (off or Showdown art).
 * Under the Classic look nothing here draws, and stock Showdown keeps its own background exactly as before.
 *
 * @license AGPLv3
 */

import { TL } from "./battle-dex";
import { PS, Config } from "./client-main";
import { PLCBackgroundEngine } from "./plc-background-engine";

type Arrangement = PLCBackgroundEngine.Arrangement;
type Effect = PLCBackgroundEngine.Effect;

export type PLCBackgroundKind = 'off' | 'native' | 'halftone' | 'pattern';
export type PLCNativeArt = 'horizon' | 'ocean' | 'shaymin' | 'charizards';

/** The stored preference, as PokéTools stores it (`player_backgrounds`). */
export interface PLCBackgroundPreference {
	kind: PLCBackgroundKind;
	nativeArt: PLCNativeArt | null;
	source: 'signatures' | 'pick';
	species: string[];
	figureCount: number;
	arrangement: Arrangement;
	effects: Effect[];
}

/** What a preference resolves to; ink is not stored, it follows the light or dark theme. */
export type PLCResolvedBackground =
	{ kind: 'off', isDefault: boolean } |
	{ kind: 'native', isDefault: boolean, nativeArt: PLCNativeArt } |
	{ kind: 'halftone', isDefault: boolean, species: string[], arrangement: Arrangement, effects: Effect[] } |
	{ kind: 'pattern', isDefault: boolean, species: string[] };

export interface PLCBackgroundAccount {
	stored: PLCBackgroundPreference | null;
	resolved: PLCResolvedBackground;
	signatures: string[];
}

export const PLC_NATIVE_ARTS: { id: PLCNativeArt, title: string, artist: string, url: string }[] = [
	{ id: 'charizards', title: 'Charizards', artist: 'Jessica Valencia', url: 'https://lit.link/en/seiryuuden' },
	{
		id: 'horizon', title: 'Horizon', artist: 'Vivian Zou',
		url: 'https://vtas.deviantart.com/art/Pokemon-Horizon-312267168',
	},
	{
		id: 'ocean', title: 'Sunrise Ocean', artist: 'Quanyails',
		url: 'https://quanyails.deviantart.com/art/Sunrise-Ocean-402667154',
	},
	{ id: 'shaymin', title: 'Shaymin', artist: 'Daniel Kong', url: 'http://cargocollective.com/bluep' },
];

export const PLC_DEFAULT_SETTINGS: Omit<PLCBackgroundPreference, 'kind'> = {
	nativeArt: null,
	source: 'signatures',
	species: [],
	figureCount: PLCBackgroundEngine.MAX_FIGURES,
	arrangement: PLCBackgroundEngine.DEFAULT_ARRANGEMENT,
	effects: PLCBackgroundEngine.DEFAULT_EFFECTS.slice(),
};

const LOCAL_KEY = 'plc_background';
const MANIFEST = 'plates.v1.json';
const MAX_DPR = 2;
/** The first type's colour, as on PokéTools (its type tokens). */
const TYPE_HSL: { [type: string]: [number, number, number] } = {
	Normal: [60, 5, 65], Fire: [10, 80, 55], Water: [215, 75, 55], Electric: [48, 90, 55], Grass: [140, 55, 45],
	Ice: [195, 70, 65], Fighting: [5, 55, 40], Poison: [280, 50, 50], Ground: [35, 60, 50], Flying: [225, 60, 70],
	Psychic: [340, 65, 55], Bug: [80, 55, 45], Rock: [42, 45, 40], Ghost: [270, 40, 40], Dragon: [250, 55, 50],
	Dark: [20, 15, 30], Steel: [220, 15, 60], Fairy: [330, 55, 65],
};

function hslToRgb(h: number, s: number, l: number): PLCBackgroundEngine.RGB {
	const k = (n: number) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function typeInk(types: readonly string[]): PLCBackgroundEngine.RGB {
	const hsl = TYPE_HSL[types[0] || ''];
	return hsl ? hslToRgb(hsl[0], hsl[1] / 100, hsl[2] / 100) : [150, 150, 150];
}

/** A CSS colour (hex or rgb()) as RGB; null for anything else. */
export function plcParseColor(value: string): PLCBackgroundEngine.RGB | null {
	const v = value.trim();
	let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
	if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
	m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
	if (m) return [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16)];
	m = /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/.exec(v);
	if (m) return [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3]))];
	return null;
}

/** Resolves a preference against the player's signatures exactly as PokéTools does (`resolveBackground`). */
export function plcResolveBackground(
	stored: PLCBackgroundPreference | null, signatureSpecies: readonly string[]
): PLCResolvedBackground {
	const max = PLCBackgroundEngine.MAX_FIGURES;
	const signatures = signatureSpecies.slice(0, max);
	if (!stored) {
		return signatures.length ? { kind: 'pattern', isDefault: true, species: signatures } : { kind: 'off', isDefault: true };
	}
	switch (stored.kind) {
	case 'off':
		return { kind: 'off', isDefault: false };
	case 'native':
		return stored.nativeArt ?
			{ kind: 'native', isDefault: false, nativeArt: stored.nativeArt } : { kind: 'off', isDefault: false };
	case 'pattern':
		return { kind: 'pattern', isDefault: false, species: signatures };
	case 'halftone': {
		const species = stored.source === 'pick' ? stored.species.slice(0, max) : signatures.slice(0, stored.figureCount);
		if (!species.length) return { kind: 'off', isDefault: false };
		const effects = PLCBackgroundEngine.EFFECTS.filter(e => stored.effects.includes(e));
		return { kind: 'halftone', isDefault: false, species, arrangement: stored.arrangement, effects };
	}
	}
	return { kind: 'off', isDefault: false };
}

/** Plate base URL (https, or root-relative / http on a local test host), or null: then only Off and Showdown art exist. */
function platesBase(): string | null {
	const raw = (Config.plcBackgroundPlatesUrl || '').trim().replace(/\/+$/, '');
	if (!raw) return null;
	if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
	if (/^https:\/\/[^\s/]+(\/\S*)?$/.test(raw)) return raw;
	if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(raw)) return raw;
	return null;
}

function backgroundUrl(): string | null {
	return Config.plcApiOrigin ? Config.plcApiOrigin + '/api/showdown/background' : null;
}

function request(method: 'GET' | 'PUT', url: string, body?: unknown): Promise<{ status: number, data: any }> {
	return new Promise(resolve => {
		const xhr = new XMLHttpRequest();
		xhr.open(method, url, true);
		xhr.withCredentials = true;
		if (body !== undefined) xhr.setRequestHeader('Content-Type', 'application/json');
		xhr.onreadystatechange = () => {
			if (xhr.readyState !== 4) return;
			let parsed = null;
			try {
				parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
			} catch {}
			resolve({ status: xhr.status, data: parsed });
		};
		xhr.onerror = () => resolve({ status: 0, data: null });
		xhr.send(body === undefined ? null : JSON.stringify(body));
	});
}

/** An uncredentialed GET (plates and their manifest are public, same-site or https). */
function getResource<T extends 'blob' | 'json'>(url: string, type: T): Promise<T extends 'blob' ? Blob : unknown> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('GET', url, true);
		xhr.responseType = type;
		xhr.onload = () => {
			if (xhr.status === 200) resolve(xhr.response);
			else reject(new Error(`${url} answered ${xhr.status}`));
		};
		xhr.onerror = () => reject(new Error(`${url} did not answer`));
		xhr.send();
	});
}

function decodeImage(url: string): Promise<PLCBackgroundEngine.DecodedImage> {
	return getResource(url, 'blob').then(blob => createImageBitmap(blob, { premultiplyAlpha: 'none' })).then(bitmap => {
		try {
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('no 2d context');
			ctx.drawImage(bitmap, 0, 0);
			const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
			return { data: image.data, width: image.width, height: image.height };
		} finally {
			bitmap.close();
		}
	});
}

function readLocal(): PLCBackgroundPreference | null {
	try {
		const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
		if (raw?.kind === 'native' && PLC_NATIVE_ARTS.some(a => a.id === raw.nativeArt)) {
			return { ...PLC_DEFAULT_SETTINGS, kind: 'native', nativeArt: raw.nativeArt };
		}
		if (raw?.kind === 'off') return { ...PLC_DEFAULT_SETTINGS, kind: 'off' };
	} catch {}
	return null;
}

export const PLCBackground = new class {
	/** The PokéTools account's background, or null while signed out (or before the first read answers). */
	account: PLCBackgroundAccount | null = null;
	/** The signed-out choice: off or Showdown art, kept in this browser. */
	local: PLCBackgroundPreference | null = readLocal();
	/** Set once the first read answered (or failed), so the chooser knows whether the player is signed in. */
	loaded = false;
	private source: Promise<PLCBackgroundEngine.PlateSource | null> | null = null;
	private drawing = 0;
	private resizeTimer = 0;
	private listeners: (() => void)[] = [];
	private lastDrawKey = '';

	subscribe(listener: () => void) {
		this.listeners.push(listener);
		return () => {
			const i = this.listeners.indexOf(listener);
			if (i >= 0) this.listeners.splice(i, 1);
		};
	}
	private emit() {
		for (const listener of this.listeners) listener();
	}

	/** Whether this deployment has plates, i.e. whether halftone and the signature pattern exist. */
	hasPlates() {
		return !!platesBase();
	}
	isClassic() {
		return document.documentElement.getAttribute('data-plc-look') === 'classic';
	}
	/** The background to show now: the account's while signed in, otherwise the local choice. */
	resolved(): PLCResolvedBackground {
		if (this.account) return this.account.resolved;
		return plcResolveBackground(this.local, []);
	}

	init() {
		window.addEventListener('resize', () => {
			clearTimeout(this.resizeTimer);
			this.resizeTimer = window.setTimeout(() => this.apply(), 200);
		});
		PS.prefs.subscribe(key => {
			if (!key || key === 'theme') this.apply();
		});
		const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
		mq?.addEventListener?.('change', () => this.apply());
		this.apply();
		this.refresh();
	}

	/** Reads the signed-in player's background from PokéTools; a 401 (or no PokéTools origin) means signed out. */
	refresh(): Promise<void> {
		const url = backgroundUrl();
		if (!url) {
			this.loaded = true;
			this.emit();
			return Promise.resolve();
		}
		return request('GET', url).then(res => {
			this.account = res.status === 200 && res.data?.success ? res.data.data as PLCBackgroundAccount : null;
			this.loaded = true;
			this.apply();
			this.emit();
		});
	}

	/**
	 * Saves a choice: to the PokéTools account while signed in (so the profile shows it too), otherwise in this browser
	 * (off or Showdown art only). Resolves to an error message, or null when it saved.
	 */
	save(pref: PLCBackgroundPreference): Promise<string | null> {
		const url = backgroundUrl();
		if (this.account && url) {
			return request('PUT', url, pref).then(res => {
				if (res.status === 200 && res.data?.success) {
					this.account = res.data.data as PLCBackgroundAccount;
					this.apply();
					this.emit();
					return null;
				}
				if (res.status === 401) {
					this.account = null;
					this.apply();
					this.emit();
				}
				return String(res.data?.error || TL`Could not save the background.`);
			});
		}
		if (pref.kind !== 'off' && pref.kind !== 'native') {
			return Promise.resolve(TL`Sign in with PokéTools to use your own Pokémon.`);
		}
		this.local = pref;
		try {
			localStorage.setItem(LOCAL_KEY, JSON.stringify({ kind: pref.kind, nativeArt: pref.nativeArt }));
		} catch {}
		this.apply();
		this.emit();
		return Promise.resolve(null);
	}

	/** The plate source, loaded once; null when this deployment has no plates or the manifest is missing. */
	plates(): Promise<PLCBackgroundEngine.PlateSource | null> {
		const base = platesBase();
		if (!base) return Promise.resolve(null);
		this.source ||= getResource(`${base}/${MANIFEST}`, 'json').then((manifest: unknown) => (
			PLCBackgroundEngine.isPlateManifest(manifest) ?
				PLCBackgroundEngine.createManifestPlateSource({ manifest, baseUrl: base, decode: decodeImage }) : null
		)).catch(() => null);
		return this.source;
	}

	/** Draws the current background, or takes everything down under the Classic look. */
	apply() {
		const root = document.documentElement;
		const resolved = this.resolved();
		if (this.isClassic() || resolved.kind === 'off' ||
			(resolved.kind !== 'native' && (!this.hasPlates() || !resolved.species.length))) {
			this.teardown();
			return;
		}
		if (resolved.kind === 'native') {
			this.removeCanvas();
			this.showNative(resolved.nativeArt);
			root.setAttribute('data-plc-bg', 'native');
			return;
		}
		this.removeNative();
		root.setAttribute('data-plc-bg', 'art');
		this.drawArt(resolved);
	}

	private teardown() {
		document.documentElement.removeAttribute('data-plc-bg');
		this.removeCanvas();
		this.removeNative();
		this.lastDrawKey = '';
	}

	private showNative(art: PLCNativeArt) {
		const info = PLC_NATIVE_ARTS.find(a => a.id === art)!;
		let layer = document.getElementById('plc-bg-native');
		if (!layer) {
			layer = document.createElement('div');
			layer.id = 'plc-bg-native';
			layer.setAttribute('aria-hidden', 'true');
			document.body.insertBefore(layer, document.body.firstChild);
		}
		const base = `${location.protocol !== 'http:' ? 'https:' : ''}//${Config.routes.client}/`;
		layer.style.backgroundImage = `url(${base}fx/client-bg-${art}.jpg)`;
		let credit = document.getElementById('plc-bg-credit') as HTMLAnchorElement | null;
		if (!credit) {
			credit = document.createElement('a');
			credit.id = 'plc-bg-credit';
			credit.target = '_blank';
			credit.rel = 'noopener noreferrer';
			document.body.appendChild(credit);
		}
		credit.href = info.url;
		credit.textContent = `"${info.title}" ${TL`by`} ${info.artist}`;
	}

	private removeNative() {
		document.getElementById('plc-bg-native')?.remove();
		document.getElementById('plc-bg-credit')?.remove();
	}

	private removeCanvas() {
		document.getElementById('plc-bg-canvas')?.remove();
		this.drawing++;
	}

	private drawArt(resolved: Extract<PLCResolvedBackground, { kind: 'halftone' | 'pattern' }>) {
		const width = window.innerWidth;
		const height = window.innerHeight;
		const dark = document.body.classList.contains('dark');
		const paper = plcParseColor(getComputedStyle(document.documentElement).getPropertyValue('--pt-page')) ||
			(dark ? [28, 24, 18] as PLCBackgroundEngine.RGB : [247, 239, 222] as PLCBackgroundEngine.RGB);
		const key = [resolved.kind, resolved.species.join(','), resolved.kind === 'halftone' ? resolved.arrangement : '',
			resolved.kind === 'halftone' ? resolved.effects.join(',') : '', dark ? 'dark' : 'light', paper.join(','),
			width, height].join('|');
		if (key === this.lastDrawKey && document.getElementById('plc-bg-canvas')) return;
		this.lastDrawKey = key;
		const run = ++this.drawing;
		this.plates().then(source => {
			if (!source || run !== this.drawing) return null;
			return Promise.all(resolved.species.slice(0, PLCBackgroundEngine.MAX_FIGURES).map(id => {
				const entry = source.entry(id);
				if (!entry) return Promise.resolve(null);
				return source.load(id).then(plate => ({ plate, color: typeInk(entry.types) }), () => null);
			}));
		}).then(loaded => {
			if (!loaded || run !== this.drawing) return;
			const figures = loaded.filter(Boolean) as PLCBackgroundEngine.BackgroundFigure[];
			if (!figures.length) {
				this.teardown();
				return;
			}
			const ink: PLCBackgroundEngine.Ink = dark ? 'dark' : 'light';
			const spec: PLCBackgroundEngine.BackgroundSpec = resolved.kind === 'halftone' ?
				{ kind: 'halftone', figures, arrangement: resolved.arrangement, effects: resolved.effects, ink, paper } :
				{ kind: 'pattern', figures, ink, paper };
			const dpr = Math.min(MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
			const { raster } = PLCBackgroundEngine.composeBackground(spec, {
				width, height, dpr, zone: { x: 0, y: 0, w: width, h: height },
			});
			let canvas = document.getElementById('plc-bg-canvas') as HTMLCanvasElement | null;
			if (!canvas) {
				canvas = document.createElement('canvas');
				canvas.id = 'plc-bg-canvas';
				canvas.setAttribute('aria-hidden', 'true');
				document.body.insertBefore(canvas, document.body.firstChild);
			}
			canvas.width = raster.width;
			canvas.height = raster.height;
			canvas.getContext('2d')?.putImageData(new ImageData(raster.data as any, raster.width, raster.height), 0, 0);
		}).catch(() => {
			if (run === this.drawing) this.teardown();
		});
	}
};

PLCBackground.init();
