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

// Showdown+ HD sprites (/showdownplus/, PolyForm Noncommercial, renders load from the
// author's GitHub repositories). Set to false to switch it off for everyone without a rebuild.
Config.showdownPlus = true;

// Decision D3 (AGPLv3): visible Source link in the main menu footer.
Config.sourceRepo = 'https://github.com/nattiini45/pokemon-showdown-client';

// PLC-PATCH (Step 2.5): PokéTools SSO login assertion bridge.
// On localhost/127.0.0.1 only, `?plcApi=http://localhost:3000` overrides the API origin for local testing.
(function () {
	var apiOrigin = 'https://plc-toolkit.com';
	if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.slice(-10) === '.localhost')) {
		try {
			var params = new URLSearchParams(location.search);
			var override = params.get('plcApi');
			if (override && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)(:\d+)?$/i.test(override)) {
				apiOrigin = override;
			}
		} catch (e) {}
	}
	Config.assertionUrl = apiOrigin + '/api/showdown/assertion';
	Config.signInUrl = apiOrigin + '/auth/signin?callbackUrl=/showdown';
	Config.profileSettingsUrl = apiOrigin + '/settings';
})();

Config.roomsFirstOpenScript = function () {
};

Config.customcolors = {};
/*** Begin automatically generated configuration ***/
Config.version = "0.11.2 (348abde4)";
Config.sourceCommit = "348abde411cfb0112863b14e2048a733f0e79b31";
Config.translationCachebuster = "b3c670c0";

Config.routes = {
	root: 'plc-toolkit.com',
	client: 'showdown.plc-toolkit.com',
	dex: 'dex.pokemonshowdown.com',
	replays: 'replay.pokemonshowdown.com',
	users: 'pokemonshowdown.com/users',
	teams: 'teams.pokemonshowdown.com',
};
/*** End automatically generated configuration ***/