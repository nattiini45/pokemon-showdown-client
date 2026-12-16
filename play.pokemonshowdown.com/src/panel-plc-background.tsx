/**
 * PLC-PATCH: the PokéTools background chooser (Options > Appearance > Background under the PokéTools look).
 * The model and the drawing live in plc-backgrounds.ts.
 *
 * @license AGPLv3
 */

import { Dex, TL } from "./battle-dex";
import { PS, Config } from "./client-main";
import { PSRoomPanel, PSPanelWrapper } from "./panels";
import { PLCBackgroundEngine } from "./plc-background-engine";
import {
	PLCBackground, PLC_DEFAULT_SETTINGS, PLC_NATIVE_ARTS, type PLCBackgroundKind, type PLCBackgroundPreference,
	type PLCNativeArt,
} from "./plc-backgrounds";

/** Offsets in fx/client-bgsheet.png, as in the stock background list. */
const NATIVE_THUMB: { [art: string]: string } = {
	charizards: '0 0', horizon: '0 -90px', ocean: '0 -270px', shaymin: '0 -360px',
};
function arrangementLabel(arrangement: string) {
	switch (arrangement) {
	case 'single': return TL`Single Pokémon`;
	case 'poster': return TL`A · Team poster`;
	case 'cards': return TL`B · Slanted cards`;
	case 'peek': return TL`C · Edge peeks`;
	}
	return arrangement;
}
function effectLabel(effect: string) {
	switch (effect) {
	case 'rays': return TL`Rays`;
	case 'focus': return TL`Focus lines`;
	case 'rings': return TL`Rings`;
	case 'offset': return TL`Offset print`;
	}
	return effect;
}
const NONSTANDARD = ['CAP', 'Custom', 'LGPE', 'Pokestar'];

class PLCBackgroundPanel extends PSRoomPanel {
	static readonly id = 'plcbackground';
	static readonly routes = ['plcbackground'];
	static readonly location = 'modal-popup';
	static readonly noURL = true;

	declare state: {
		draft?: PLCBackgroundPreference,
		status?: string,
		saving?: boolean,
		source?: PLCBackgroundEngine.PlateSource | null,
		query?: string,
	};
	unsubscribe: (() => void) | null = null;

	override componentDidMount() {
		super.componentDidMount();
		this.unsubscribe = PLCBackground.subscribe(() => this.forceUpdate());
		void PLCBackground.plates().then(source => this.setState({ source }));
		if (!PLCBackground.loaded) void PLCBackground.refresh();
	}
	override componentWillUnmount() {
		this.unsubscribe?.();
		super.componentWillUnmount();
	}

	/** The choice being edited: the unsaved draft, else what is stored, else the default. */
	draft(): PLCBackgroundPreference {
		if (this.state.draft) return this.state.draft;
		const account = PLCBackground.account;
		if (account) {
			if (account.stored) return account.stored;
			return { ...PLC_DEFAULT_SETTINGS, kind: account.signatures.length && PLCBackground.hasPlates() ? 'pattern' : 'off' };
		}
		return PLCBackground.local || { ...PLC_DEFAULT_SETTINGS, kind: 'off' };
	}
	change(patch: Partial<PLCBackgroundPreference>) {
		this.setState({ draft: { ...this.draft(), ...patch }, status: undefined });
	}

	setKind = (ev: Event) => {
		const kind = (ev.currentTarget as HTMLInputElement).value as PLCBackgroundKind;
		const draft = this.draft();
		this.change({ kind, nativeArt: kind === 'native' ? draft.nativeArt || 'charizards' : draft.nativeArt });
	};
	setNative = (ev: Event) => {
		this.change({ kind: 'native', nativeArt: (ev.currentTarget as HTMLButtonElement).value as PLCNativeArt });
		ev.preventDefault();
	};
	setSource = (ev: Event) => {
		this.change({ source: (ev.currentTarget as HTMLInputElement).value as 'signatures' | 'pick' });
	};
	setCount = (ev: Event) => {
		this.change({ figureCount: Number((ev.currentTarget as HTMLSelectElement).value) });
	};
	setArrangement = (ev: Event) => {
		this.change({ arrangement: (ev.currentTarget as HTMLInputElement).value as PLCBackgroundEngine.Arrangement });
	};
	toggleEffect = (ev: Event) => {
		const effect = (ev.currentTarget as HTMLInputElement).value as PLCBackgroundEngine.Effect;
		const effects = this.draft().effects;
		this.change({ effects: effects.includes(effect) ? effects.filter(e => e !== effect) : [...effects, effect] });
	};
	removeSpecies = (ev: Event) => {
		const id = (ev.currentTarget as HTMLButtonElement).value;
		this.change({ species: this.draft().species.filter(s => s !== id) });
		ev.preventDefault();
	};
	addSpecies = (ev: Event) => {
		ev.preventDefault();
		const input = this.base?.querySelector<HTMLInputElement>('input[name=plcbgspecies]');
		const species = Dex.species.get(input?.value || '');
		const draft = this.draft();
		if (!species.exists || species.num <= 0 || NONSTANDARD.includes(species.isNonstandard || '')) {
			this.setState({ status: TL`Unknown Pokémon.` });
			return;
		}
		if (draft.species.length >= PLCBackgroundEngine.MAX_FIGURES || draft.species.includes(species.id)) {
			if (input) input.value = '';
			return;
		}
		this.change({ source: 'pick', species: [...draft.species, species.id] });
		if (input) input.value = '';
	};
	save = (ev: Event) => {
		ev.preventDefault();
		const draft = this.draft();
		this.setState({ saving: true, status: undefined });
		void PLCBackground.save(draft).then(error => {
			if (error) {
				this.setState({ saving: false, status: error });
			} else {
				this.setState({ saving: false, draft: undefined, status: TL`Saved.` });
			}
		});
	};

	speciesName(id: string) {
		const species = Dex.species.get(id);
		return species.exists ? species.name : id;
	}
	comingSoon(id: string) {
		const source = this.state.source;
		return !!source && !source.entry(id);
	}
	renderSpeciesList(ids: readonly string[]) {
		return ids.map(id => <span class="plc-bg-chip">
			{this.speciesName(id)}
			{this.comingSoon(id) && <em class="plc-bg-soon"> · {TL`Art coming soon`}</em>}
		</span>);
	}
	renderSpeciesOptions() {
		type DexEntry = { name: string, num: number, isNonstandard?: string };
		const dex = (window as any).BattlePokedex as { [id: string]: DexEntry } | undefined;
		if (!dex) return null;
		const names: string[] = [];
		for (const id in dex) {
			const entry = dex[id];
			if (entry.num > 0 && !NONSTANDARD.includes(entry.isNonstandard || '')) names.push(entry.name);
		}
		return <datalist id="plcbgspecieslist">{names.map(name => <option value={name} />)}</datalist>;
	}

	renderNative(draft: PLCBackgroundPreference) {
		return <div class="bglist">
			{PLC_NATIVE_ARTS.map(art => <button
				onClick={this.setNative} value={art.id}
				class={draft.kind === 'native' && draft.nativeArt === art.id ? 'option cur' : 'option'}
			>
				<span class="bg" style={`background-position: ${NATIVE_THUMB[art.id]}`}></span>{}
				{art.title}<br /><small>{TL`by`} {art.artist}</small>
			</button>)}
			<div style="clear: left"></div>
		</div>;
	}

	renderHalftone(draft: PLCBackgroundPreference) {
		const signatures = PLCBackground.account?.signatures || [];
		const count = Math.min(draft.figureCount, signatures.length);
		return <div>
			<p><strong>{TL`Pokémon`}</strong></p>
			<p>
				<label class="checkbox"><input
					type="radio" name="plcbgsource" value="signatures" checked={draft.source === 'signatures'} onChange={this.setSource}
				/> {TL`My signatures`} ({signatures.length})</label>{} {}
				<label class="checkbox"><input
					type="radio" name="plcbgsource" value="pick" checked={draft.source === 'pick'} onChange={this.setSource}
				/> {TL`Pick freely`}</label>
			</p>
			{draft.source === 'signatures' ? <div>
				{signatures.length ? <p>
					<label class="optlabel">{TL.label(TL`How many`)}<select
						name="plcbgcount" class="select" value={String(Math.max(1, count))} onChange={this.setCount}
					>
						{signatures.map((_, i) => <option value={String(i + 1)}>{i + 1}</option>)}
					</select></label>
				</p> : <p class="plc-bg-note">{TL`You have no signature Pokémon yet. Pick Pokémon freely instead.`}</p>}
				<p class="plc-bg-chips">{this.renderSpeciesList(signatures.slice(0, Math.max(1, count)))}</p>
			</div> : <div>
				<p class="plc-bg-chips">{draft.species.map(id => <span class="plc-bg-chip">
					{this.speciesName(id)}
					{this.comingSoon(id) && <em class="plc-bg-soon"> · {TL`Art coming soon`}</em>}
					{} <button class="button" value={id} onClick={this.removeSpecies} aria-label={TL`Remove` + ' ' + this.speciesName(id)}>
						<i class="fa fa-times" aria-hidden></i>
					</button>
				</span>)}</p>
				{draft.species.length < PLCBackgroundEngine.MAX_FIGURES && <p>
					<input
						name="plcbgspecies" class="textbox" list="plcbgspecieslist" autocomplete="off"
						placeholder={TL`Add a Pokémon`} aria-label={TL`Add a Pokémon`}
					/> <button class="button" onClick={this.addSpecies}>{TL`Add`}</button>
					{this.renderSpeciesOptions()}
				</p>}
				<p class="plc-bg-note">{TL`Up to 6.`} {draft.species.length}/6</p>
			</div>}
			<p><strong>{TL`Arrangement`}</strong></p>
			<p>{PLCBackgroundEngine.ARRANGEMENTS.map(a => <label class="checkbox"><input
				type="radio" name="plcbgarrangement" value={a} checked={draft.arrangement === a} onChange={this.setArrangement}
			/> {arrangementLabel(a)}<br /></label>)}</p>
			<p><strong>{TL`Effects`}</strong></p>
			<p>{PLCBackgroundEngine.EFFECTS.map(e => <label class="checkbox"><input
				type="checkbox" name="plcbgeffect" value={e} checked={draft.effects.includes(e)} onChange={this.toggleEffect}
			/> {effectLabel(e)}{} </label>)}</p>
		</div>;
	}

	override render() {
		const room = this.props.room;
		if (!PLCBackground.loaded) {
			return <PSPanelWrapper room={room} width={480}><div class="pad"><p>{TL`Loading...`}</p></div></PSPanelWrapper>;
		}
		const signedIn = !!PLCBackground.account;
		const plates = PLCBackground.hasPlates();
		const draft = this.draft();
		const kinds: [PLCBackgroundKind, string][] = [['off', TL`Off`], ['native', TL`Showdown art`]];
		if (signedIn && plates) kinds.push(['halftone', TL`Halftone`], ['pattern', TL`Signature pattern`]);
		const isDefault = signedIn && !PLCBackground.account!.stored && !this.state.draft;

		return <PSPanelWrapper room={room} width={480}><form class="pad plc-bg-chooser" onSubmit={this.save}>
			<p><strong>{TL`Background`}</strong></p>
			<p>{kinds.map(([kind, label]) => <label class="checkbox"><input
				type="radio" name="plcbgkind" value={kind} checked={draft.kind === kind} onChange={this.setKind}
			/> {label}<br /></label>)}</p>
			{isDefault && <p class="plc-bg-note">{TL`You are on the default. Save a choice to keep it.`}</p>}
			{draft.kind === 'native' && this.renderNative(draft)}
			{draft.kind === 'halftone' && this.renderHalftone(draft)}
			{draft.kind === 'pattern' && <div>
				<p class="plc-bg-note">{TL`A quiet pattern of all your signature Pokémon.`}</p>
				<p class="plc-bg-chips">{this.renderSpeciesList(PLCBackground.account?.signatures || [])}</p>
			</div>}
			{signedIn ?
				<p class="plc-bg-note">{TL`Saved to your PokéTools account: your profile shows it too.`}</p> :
				<p class="plc-bg-note">
					{TL`Saved in this browser.`} {}
					{plates && Config.signInUrl && <a href={Config.signInUrl} target="_blank" rel="noopener noreferrer">
						{TL`Sign in with PokéTools to use your own Pokémon.`}
					</a>}
				</p>}
			{!!this.state.status && <p class={this.state.status === TL`Saved.` ? 'plc-bg-note' : 'error'}>{this.state.status}</p>}
			<p class="buttonbar">
				<button type="submit" class="button" disabled={this.state.saving}><strong>{TL`Save`}</strong></button> {}
				<button type="button" data-cmd="/close" class="button">{TL`Close`}</button>
			</p>
		</form></PSPanelWrapper>;
	}
}

PS.addRoomType(PLCBackgroundPanel);
