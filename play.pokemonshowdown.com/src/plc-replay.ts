/**
 * PLC-PATCH: replay viewer for battles recorded by PokéTools.
 *
 * Served as `/replay/<battleId>` (the host rewrites it to `replay.html`). PokéTools keeps the
 * spectator log of every battle it records as a game; this page fetches it from
 * `<Config.plcApiOrigin>/api/showdown/battles/<battleId>/log` and plays it with the normal battle
 * engine and replay controls. No log ever reaches a server of ours from here, and no cookie is sent.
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

const BATTLE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const BATTLE_ID_MAX_LENGTH = 128;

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
	/** The PokéTools log endpoint of a battle, or null without a usable PokéTools origin. */
	logUrl(apiOrigin: string | undefined, battleId: string): string | null {
		if (!apiOrigin || !/^https?:\/\/[^/?#]+$/i.test(apiOrigin)) return null;
		return `${apiOrigin}/api/showdown/battles/${battleId}/log`;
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
	start() {
		this.$el = $('.plc-replay-wrapper');
		const battleId = PLCReplayUtils.battleIdFromLocation(location.pathname, location.search);
		if (!battleId) {
			this.showStatus("This replay link is not valid.");
			return;
		}
		const url = PLCReplayUtils.logUrl(Config.plcApiOrigin, battleId);
		if (!url) {
			this.showStatus("Replays are not set up on this server.");
			return;
		}
		this.showStatus("Loading replay...");
		fetch(url, { credentials: 'omit' }).then(response => {
			if (response.status === 404) throw new Error('not-found');
			if (!response.ok) throw new Error('unavailable');
			return response.json();
		}).then((data: unknown) => {
			if (!PLCReplayUtils.isReplayData(data)) throw new Error('unavailable');
			this.showStatus('');
			this.init(data);
		}).catch((err: Error) => {
			this.showStatus(err?.message === 'not-found' ?
				"This replay is not available. It may not be recorded yet, or it was removed." :
				"The replay could not be loaded. Please try again later.");
		});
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
