const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {describe, it} = require('node:test');

const context = vm.createContext({window: {}, Config: {}});
for (const file of ['battle-dex-data.js', 'battle-dex.js']) {
	vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../play.pokemonshowdown.com/js', file), 'utf8'), context);
}
const {teambuilderFormatId, Dex} = context;

describe('teambuilderFormatId', () => {
	it('files PokéTools [PLC] formats under Gen 9', () => {
		assert.equal(teambuilderFormatId('plcevoligas1'), 'gen9plcevoligas1');
		assert.equal(teambuilderFormatId('plcevoligas1pool'), 'gen9plcevoligas1pool');
		assert.equal(Dex.formats.get('gen9plcevoligas1').gen, 9);
	});

	it('moves PokéTools teams saved under Gen 6 to Gen 9', () => {
		assert.equal(teambuilderFormatId('gen6plcgen9ouv1'), 'gen9plcgen9ouv1');
	});

	it('keeps other formats without a gen prefix in Gen 6, and gen-prefixed ids as they are', () => {
		assert.equal(teambuilderFormatId('ou'), 'gen6ou');
		assert.equal(teambuilderFormatId('gen9ou'), 'gen9ou');
		assert.equal(teambuilderFormatId('gen6ou'), 'gen6ou');
		assert.equal(teambuilderFormatId('gen9'), 'gen9');
	});
});
