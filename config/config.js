/** @type {import('../play.pokemonshowdown.com/src/client-main').PSConfig} */
var Config = Config || {};

/* version */ Config.version = "0";

Config.bannedHosts = ['cool.jit.su', 'pokeball-nixonserver.rhcloud.com'];

Config.whitelist = [
	'wikipedia.org',
	'plc-toolkit.com',
];

// `defaultserver` specifies the server to use when the domain name in the
// address bar is `Config.routes.client`.
Config.defaultserver = {
	id: 'plc',
	host: 'showdown.plc-toolkit.com',
	port: 443,
	httpport: 8000,
	altport: 80,
	registered: false,
};

// Decision D4: sprites and audio are hotlinked from play.pokemonshowdown.com
// while client scripts, styles, fx, and data are served from showdown.plc-toolkit.com.
Config.assetHost = 'play.pokemonshowdown.com';

// Decision D3 (AGPLv3): visible Source link in the main menu footer.
Config.sourceRepo = 'https://github.com/nattiini45/pokemon-showdown-client';

Config.roomsFirstOpenScript = function () {
};

Config.customcolors = {};
