const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {describe, it} = require('node:test');

const context = {window: {}, Config: {}};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../play.pokemonshowdown.com/js/plc-replay.js'), 'utf8'), context);
const {PLCReplayUtils} = context.window;

describe('PLCReplayUtils.battleIdFromLocation', () => {
	it('reads the battle id from /replay/<battleId>', () => {
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/battle-plcgen9ouv1-42', ''), 'battle-plcgen9ouv1-42');
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/battle-plcgen9ouv1-42/', ''), 'battle-plcgen9ouv1-42');
	});

	it('falls back to ?battle=<battleId> on replay.html', () => {
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay.html', '?battle=battle-plcgen9ouv1-42'), 'battle-plcgen9ouv1-42');
	});

	it('refuses ids that could change the log URL', () => {
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/..%2F..%2Fapi', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/battle-x-1%3Fa%3D1', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay.html', '?battle=https://evil.example/x'), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/Battle-X-1', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/battle', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/replay/%E0%A4%A', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation('/', ''), null);
		assert.equal(PLCReplayUtils.battleIdFromLocation(`/replay/battle-${'a'.repeat(200)}-1`, ''), null);
	});
});

describe('PLCReplayUtils.logUrl', () => {
	it('builds the PokéTools log endpoint', () => {
		assert.equal(
			PLCReplayUtils.logUrl('https://plc-toolkit.com', 'battle-plcgen9ouv1-42'),
			'https://plc-toolkit.com/api/showdown/battles/battle-plcgen9ouv1-42/log'
		);
		assert.equal(
			PLCReplayUtils.logUrl('http://localhost:3010', 'battle-plcgen9ouv1-42'),
			'http://localhost:3010/api/showdown/battles/battle-plcgen9ouv1-42/log'
		);
	});

	it('needs a bare http(s) origin', () => {
		assert.equal(PLCReplayUtils.logUrl(undefined, 'battle-x-1'), null);
		assert.equal(PLCReplayUtils.logUrl('', 'battle-x-1'), null);
		assert.equal(PLCReplayUtils.logUrl('https://plc-toolkit.com/path', 'battle-x-1'), null);
		assert.equal(PLCReplayUtils.logUrl('javascript:alert(1)', 'battle-x-1'), null);
	});
});

describe('PLCReplayUtils.isReplayData', () => {
	const replay = {id: 'battle-x-1', format: 'plcx', players: ['Red', 'Blue'], uploadtime: 1, log: '|win|Red'};

	it('accepts the log endpoint shape', () => {
		assert.equal(PLCReplayUtils.isReplayData(replay), true);
	});

	it('refuses anything else', () => {
		assert.equal(PLCReplayUtils.isReplayData(null), false);
		assert.equal(PLCReplayUtils.isReplayData({success: false, code: 'showdown_replay_not_found'}), false);
		assert.equal(PLCReplayUtils.isReplayData({...replay, log: ''}), false);
		assert.equal(PLCReplayUtils.isReplayData({...replay, players: ['Red']}), false);
	});

	it('titles the page with both players', () => {
		assert.equal(PLCReplayUtils.title(replay), 'Red vs. Blue - Replay');
	});
});
