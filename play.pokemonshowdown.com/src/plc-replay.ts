/**
 * PLC-PATCH: replay viewer for battles recorded by PokéTools.
 *
 * Served as `/replay/<battleId>` (the host rewrites `/replay/*` to `replay.html`). PokéTools keeps the
 * spectator log of every battle it records as a game; this page fetches it from
 * `<Config.plcApiOrigin>/api/showdown/battles/<battleId>/log` and plays it with the normal battle
 * engine and replay controls. No log ever reaches a server of ours from here, and no cookie is sent.
 *
 * `/replay/ps/<replayId>` plays a public replay.pokemonshowdown.com replay the same way, from its
 * `<replayId>.json`. Private replays (a `-<password>pw` id) are refused.
 *
 * `?embed=1` is the PokéTools match-page player: no page header or colour switch, the theme from
 * `?theme=light|dark`, and the page's height and load errors posted to the PokéTools origin
 * (`Config.plcApiOrigin`) only.
 *
 * The playback controller is adapted from `replay-embed.ts` (Guangcong Luo, MIT).
 */

import { Battle } from "./battle";
import type { ID } from "./battle-dex";
import { BattleLog } from "./battle-log";
import { BattleSound } from "./battle-sound";
import type { PSConfig } from "./client-main";

declare const Config: PSConfig;

/** The JSON the PokéTools log endpoint answers, shaped like a replay.pokemonshowdown.com replay. */
interface PLCReplayData {
	id: string;
	format: string;
	players: [string, string];
	uploadtime: number;
	log: string;
}

type PLCReplaySource = { kind: 'plc', id: string } | { kind: 'ps', id: string };

/** What the embed posts to the PokéTools page. */
type PLCEmbedMessage =
	{ source: 'plc-replay', type: 'height', height: number } |
	{ source: 'plc-replay', type: 'error', reason: 'invalid' | 'not_found' | 'unavailable' };

const BATTLE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const BATTLE_ID_MAX_LENGTH = 128;
/** A public replay.pokemonshowdown.com id: `[server-]format-number`, never a private `-<password>pw` one. */
const PS_REPLAY_ID_PATTERN = /^(?:[a-z0-9]+-)?[a-z0-9]+-[0-9]{1,15}$/;
const PS_REPLAY_ID_MAX_LENGTH = 100;
const PS_REPLAY_ORIGIN = 'https://replay.pokemonshowdown.com';
const ORIGIN_PATTERN = /^https?:\/\/[^/?#]+$/i;

const PLCReplayUtils = {
	/** The battle id from `/replay/<battleId>`, or from `?battle=<battleId>`; null when neither is a valid id. */
	battleIdFromLocation(pathname: string, search: string): string | null {
		const pathMatch = /^\/replay\/([^/?#]+)\/?$/.exec(pathname);
		let candidate = pathMatch ? pathMatch[1] : '';
		if (!candidate) {
			const query = /[?&]battle=([^&#]*)/.exec(search);
			candidate = query ? query[1] : '';
		}
		try {
			candidate = decodeURIComponent(candidate);
		} catch {
			return null;
		}
		if (candidate.length > BATTLE_ID_MAX_LENGTH || !BATTLE_ID_PATTERN.test(candidate)) return null;
		return candidate;
	},
	/**
	 * What to play: `/replay/ps/<replayId>` is a public replay.pokemonshowdown.com replay, anything
	 * else a battle PokéTools recorded. Null when the id is not valid for its kind.
	 */
	sourceFromLocation(pathname: string, search: string): PLCReplaySource | null {
		const psMatch = /^\/replay\/ps\/([^/?#]+)\/?$/.exec(pathname);
		if (psMatch) {
			let candidate = psMatch[1];
			try {
				candidate = decodeURIComponent(candidate);
			} catch {
				return null;
			}
			if (candidate.length > PS_REPLAY_ID_MAX_LENGTH || !PS_REPLAY_ID_PATTERN.test(candidate)) return null;
			return { kind: 'ps', id: candidate };
		}
		const battleId = this.battleIdFromLocation(pathname, search);
		return battleId ? { kind: 'plc', id: battleId } : null;
	},
	/** The PokéTools log endpoint of a battle, or null without a usable PokéTools origin. */
	logUrl(apiOrigin: string | undefined, battleId: string): string | null {
		if (!apiOrigin || !ORIGIN_PATTERN.test(apiOrigin)) return null;
		return `${apiOrigin}/api/showdown/battles/${battleId}/log`;
	},
	/** The JSON of a public replay.pokemonshowdown.com replay. */
	psReplayUrl(replayId: string): string {
		return `${PS_REPLAY_ORIGIN}/${replayId}.json`;
	},
	/** `?embed=1` and `?theme=light|dark`; any other theme value is ignored. */
	embedOptions(search: string): { embed: boolean, theme: 'light' | 'dark' | null } {
		const embed = /[?&]embed=1(?:&|#|$)/.test(search);
		const theme = /[?&]theme=(light|dark)(?:&|#|$)/.exec(search);
		return { embed, theme: theme ? theme[1] as 'light' | 'dark' : null };
	},
	/** The only origin the embed posts to: the PokéTools origin, or null when it is not a plain origin. */
	parentOrigin(apiOrigin: string | undefined): string | null {
		return apiOrigin && ORIGIN_PATTERN.test(apiOrigin) ? apiOrigin : null;
	},
	/** Whether a fetched body is a replay this page can play. */
	isReplayData(data: unknown): data is PLCReplayData {
		if (!data || typeof data !== 'object') return false;
		const replay = data as Partial<PLCReplayData>;
		return typeof replay.id === 'string' && typeof replay.log === 'string' && replay.log.length > 0 &&
			Array.isArray(replay.players) && replay.players.length === 2 &&
			typeof replay.format === 'string';
	},
	/** The page title for a replay: "p1 vs. p2 - Replay". */
	title(replay: PLCReplayData) {
		return `${replay.players[0]} vs. ${replay.players[1]} - Replay`;
	},
};

const PLCReplays = {
	$el: null! as JQuery,
	battle: null! as Battle,
	muted: false,
	embedTarget: null as string | null,
	start() {
		this.$el = $('.plc-replay-wrapper');
		const options = PLCReplayUtils.embedOptions(location.search);
		if (options.embed && window.parent !== window) {
			this.embedTarget = PLCReplayUtils.parentOrigin(Config.plcApiOrigin);
			document.documentElement.classList.add('plc-embed');
			this.watchHeight();
		}
		if (options.theme) document.body.classList.toggle('dark', options.theme === 'dark');
		const source = PLCReplayUtils.sourceFromLocation(location.pathname, location.search);
		if (!source) {
			this.fail('invalid', "This replay link is not valid.");
			return;
		}
		const url = source.kind === 'ps' ?
			PLCReplayUtils.psReplayUrl(source.id) :
			PLCReplayUtils.logUrl(Config.plcApiOrigin, source.id);
		if (!url) {
			this.fail('unavailable', "Replays are not set up on this server.");
			return;
		}
		this.showStatus("Loading replay...");
		$.ajax({ url, dataType: 'json', cache: true, xhrFields: { withCredentials: false } }).done((data: unknown) => {
			if (!PLCReplayUtils.isReplayData(data)) {
				this.fail('unavailable', "The replay could not be loaded. Please try again later.");
				return;
			}
			this.showStatus('');
			this.init(data);
		}).fail((xhr: JQuery.jqXHR) => {
			if (xhr.status === 404) {
				this.fail('not_found', "This replay is not available. It may not be recorded yet, or it was removed.");
			} else {
				this.fail('unavailable', "The replay could not be loaded. Please try again later.");
			}
		});
	},
	fail(reason: 'invalid' | 'not_found' | 'unavailable', message: string) {
		this.showStatus(message);
		this.post({ source: 'plc-replay', type: 'error', reason });
	},
	/** Posts to the PokéTools page only: the target origin keeps any other parent from reading it. */
	post(message: PLCEmbedMessage) {
		if (this.embedTarget) window.parent.postMessage(message, this.embedTarget);
	},
	watchHeight() {
		const page = document.querySelector('.plc-replay');
		if (!page) return;
		let last = 0;
		const report = () => {
			const height = Math.ceil(page.getBoundingClientRect().height);
			if (height === last) return;
			last = height;
			this.post({ source: 'plc-replay', type: 'height', height });
		};
		if (typeof ResizeObserver !== 'undefined') new ResizeObserver(report).observe(page);
		$(window).on('load resize', report);
		report();
	},
	showStatus(message: string) {
		$('.plc-replay-status').text(message).toggle(!!message);
	},
	init(replay: PLCReplayData) {
		document.title = PLCReplayUtils.title(replay);
		$('.plc-replay-title').text(`${replay.players[0]} vs. ${replay.players[1]}`);
		$('.plc-replay-format').text(replay.format);
		this.$el.show();

		this.$el.on('click', '.chooser button', e => {
			this.clickChangeSetting(e);
		});
		this.$el.on('click', 'button', e => {
			const action = $(e.currentTarget).data('action');
			if (action) this[action as 'play']();
		});

		this.battle = new Battle({
			id: replay.id as ID,
			$frame: this.$('.battle'),
			$logFrame: this.$('.battle-log'),
			log: replay.log.split('\n'),
			isReplay: true,
			paused: true,
			autoresize: true,
		});

		this.$('.replay-controls-2').html('<div class="chooser leftchooser speedchooser"> <em>Speed:</em> <div><button value="hyperfast">Hyperfast</button><button value="fast">Fast</button><button value="normal" class="sel">Normal</button><button value="slow">Slow</button><button value="reallyslow">Really Slow</button></div> </div> <div class="chooser colorchooser"> <em>Color&nbsp;scheme:</em> <div><button value="light">Light</button><button value="dark">Dark</button></div> </div> <div class="chooser soundchooser" style="display:none"> <em>Music:</em> <div><button class="sel" value="on">On</button><button value="off">Off</button></div> </div>');
		this.$('.colorchooser button[value=' + ($(document.body).hasClass('dark') ? 'dark' : 'light') + ']').addClass('sel');

		if (window.HTMLAudioElement) this.$('.soundchooser').show();
		this.update();
		this.battle.subscribe(state => this.update(state));
	},
	$(sel: string): JQuery {
		return this.$el.find(sel);
	},
	clickChangeSetting(e: JQuery.ClickEvent) {
		e.preventDefault();
		const $chooser = $(e.currentTarget).closest('.chooser');
		this.changeSetting($chooser, e.currentTarget.value, $(e.currentTarget));
	},
	changeSetting(type: string | JQuery, value: string, valueElem?: JQuery) {
		let $chooser;
		if (typeof type === 'string') {
			$chooser = this.$('.' + type + 'chooser');
		} else {
			$chooser = type;
			type = '';
			if ($chooser.hasClass('colorchooser')) {
				type = 'color';
			} else if ($chooser.hasClass('soundchooser')) {
				type = 'sound';
			} else if ($chooser.hasClass('speedchooser')) {
				type = 'speed';
			}
		}
		if (!valueElem) valueElem = $chooser.find('button[value=' + value + ']');

		$chooser.find('button').removeClass('sel');
		valueElem.addClass('sel');

		switch (type) {
		case 'color':
			$(document.body).toggleClass('dark', value === 'dark');
			break;

		case 'sound':
			// remember this is reversed: sound[off] === muted[true]
			this.muted = (value === 'off');
			this.battle.setMute(this.muted);
			break;

		case 'speed':
			const fadeTable = {
				hyperfast: 40,
				fast: 50,
				normal: 300,
				slow: 500,
				reallyslow: 1000,
			};
			const delayTable = {
				hyperfast: 1,
				fast: 1,
				normal: 1,
				slow: 1000,
				reallyslow: 3000,
			};
			this.battle.messageShownTime = delayTable[value as keyof typeof delayTable];
			this.battle.messageFadeTime = fadeTable[value as keyof typeof fadeTable];
			this.battle.scene.updateAcceleration();
			break;
		}
	},
	update(state?: string) {
		if (state === 'error') {
			this.battle.scene.message('<hr /><div class="chat">' + BattleLog.escapeHTML("This replay contains errors.") + '</div>');
			return;
		}

		if (BattleSound.muted && !this.muted) this.changeSetting('sound', 'off');

		const playPause = this.battle.paused ?
			'<button data-action="play"><i class="fa fa-play"></i> Play</button>' :
			'<button data-action="pause"><i class="fa fa-pause"></i> Pause</button>';
		const resetDisabled = this.battle.paused && !this.battle.started ? ' disabled' : '';
		this.$('.replay-controls').html(playPause + '<button data-action="reset"' + resetDisabled + '><i class="fa fa-undo"></i> Reset</button> <button data-action="rewind"><i class="fa fa-step-backward"></i> Last turn</button><button data-action="ff"><i class="fa fa-step-forward"></i> Next turn</button> <button data-action="ffto"><i class="fa fa-fast-forward"></i> Go to turn...</button> <button data-action="switchViewpoint"><i class="fa fa-random"></i> Switch sides</button>');
	},
	pause() {
		this.battle.pause();
	},
	play() {
		this.battle.play();
	},
	reset() {
		this.battle.reset();
	},
	ff() {
		this.battle.seekBy(1);
	},
	rewind() {
		this.battle.seekBy(-1);
	},
	ffto() {
		let turn: string | number | null = prompt('Turn?');
		if (!turn?.trim()) return;
		if (turn === 'e' || turn === 'end' || turn === 'f' || turn === 'finish') turn = Infinity;
		turn = Number(turn);
		if (isNaN(turn) || turn < 0) {
			alert("Invalid turn");
			return;
		}
		this.battle.seekTurn(turn);
	},
	switchViewpoint() {
		this.battle.switchViewpoint();
	},
};

(window as any).PLCReplayUtils = PLCReplayUtils;

if (typeof document !== 'undefined' && document.querySelector('.plc-replay-wrapper')) {
	if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
		document.body.classList.add('dark');
	}
	$(() => PLCReplays.start());
}
