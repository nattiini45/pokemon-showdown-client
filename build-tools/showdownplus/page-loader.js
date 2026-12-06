/*
 * Showdown+ page loader for the PokéTools Showdown client.
 * Derived from Showdown+ source/loader.js and source/background.js
 * (https://github.com/JxstMichie/PokemonShowdownPlus, v1.4) by JxstMichie.
 * License: PolyForm Noncommercial 1.0.0, see LICENSE in this folder. Noncommercial use only.
 *
 * Runs in the page instead of an extension: settings live in localStorage ("phd", the same
 * key ui/settings.html already falls back to), and the webRequest redirects become an
 * in-page hook on Dex.getSpriteData plus CSS for the stadium and terrain overlays.
 * HD renders still load at runtime from the author's repositories.
 */
(async () => {
  if (window.__phdLoader) return;
  if (!window.Config || Config.showdownPlus !== true) return;
  try { if (localStorage.getItem("showdownplus") === "off") return; } catch (error) {}
  window.__phdLoader = true;

  const BASE = new URL(".", document.currentScript.src).href;
  const at = (file) => BASE + file;
  const STORE = "phd";
  const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (error) { return {}; } };
  const writeStore = (values) => { try { localStorage.setItem(STORE, JSON.stringify({ ...readStore(), ...values })); } catch (error) {} };

  const addScript = (file, cfg) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = at(file);
    script.async = false;
    if (cfg) script.dataset.cfg = JSON.stringify(cfg);
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = reject;
    (document.head || document.documentElement).appendChild(script);
  });

  // config.js and patch.js are browser-API free; load them once into the page.
  await addScript("config.js");
  await addScript("patch.js");

  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = at("ui/panels.css");
  document.head.appendChild(css);

  const OVERLAYS = {
    mistyterrain: "bg_overlay/misty-terrain.png",
    electricterrain: "bg_overlay/electric-terrain.png",
    grassyterrain: "bg_overlay/grassy-terrain.png",
    psychicterrain: "bg_overlay/psycic-terrain.png",
    trickroom: "bg_overlay/trickroom.png",
    magicroom: "bg_overlay/magicroom.png",
    wonderroom: "bg_overlay/wonderroom.png"
  };
  const BACKGROUNDS = ["bg/battle-stadium.png", "bg/final-stadium.png", "bg/new-save.png"];
  const backdropUrl = at(BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)]);

  const backdrop = document.createElement("style");
  backdrop.textContent = `.backdrop[style*="sprites/gen6bgs/"] { background-image: url("${backdropUrl}") !important; top: 0 !important; left: 0 !important; width: 640px !important; height: 360px !important; background-size: cover !important; background-position: center !important; }
    .mistyterrainweather, .electricterrainweather, .grassyterrainweather, .psychicterrainweather, .trickroomweather, .magicroomweather, .wonderroomweather { background-color: transparent !important; background-size: cover !important; background-position: center !important; background-repeat: no-repeat !important; }
    ${Object.keys(OVERLAYS).map((name) => `.${name}weather { background-image: url("${at(OVERLAYS[name])}") !important; }`).join("\n    ")}`;
  (document.head || document.documentElement).appendChild(backdrop);

  function apngDuration(buffer) {
    const view = new DataView(buffer);
    let offset = 8, totalMs = 0;
    while (offset + 8 <= view.byteLength) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(view.getUint8(offset + 4), view.getUint8(offset + 5), view.getUint8(offset + 6), view.getUint8(offset + 7));
      if (type === "fcTL") {
        const delayNumerator = view.getUint16(offset + 8 + 20);
        const delayDenominator = view.getUint16(offset + 8 + 22) || 100;
        totalMs += (delayNumerator / delayDenominator) * 1000;
      } else if (type === "IEND") break;
      offset += 12 + length;
    }
    return Math.round(totalMs) || 2000;
  }

  const settings = readStore();
  phdSetLocal(phdLocalFrom(settings));
  const [list, placements, layout, moves, ui, teraTexture, bakeSource] = await Promise.all([
    fetch(at("sprites.txt")).then((response) => response.text()),
    fetch(at("render_metadata.json")).then((response) => response.json()),
    fetch(at("doubles.json")).then((response) => response.json()).then((data) => ({ doubles: data.doubles || null, hpBars: data.hpBars || null })).catch(() => null),
    fetch(at("move.json")).then((response) => response.json()).catch(() => null),
    fetch(at("ui/data.json")).then((response) => response.json()),
    fetch(at("fx/terra-transform/terra_texture.png")).then((response) => response.blob()).then((blob) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    })).catch(() => null),
    fetch(at("tera-bake.js")).then((response) => response.text()).catch(() => null),
  ]);

  // Replaces background.js's webRequest redirect: ani GIF URLs resolve to the HD render.
  // The original ani path stays in the fragment so page.js still recognises the sprite.
  const parsed = phdParseList(list);
  const ANI = /\/sprites\/(ani(?:-back)?(?:-shiny)?)\/([a-z0-9-]+)\.gif(?:\?[^#]*)?$/;
  const getSpriteData = Dex.getSpriteData;
  Dex.getSpriteData = function () {
    const sp = getSpriteData.apply(this, arguments);
    const match = sp && typeof sp.url === "string" && ANI.exec(sp.url);
    const url = match && phdRedirectUrl(parsed, match[1], match[2]);
    if (url) return { ...sp, url: `${url}#/sprites/${match[1]}/${match[2]}.gif` };
    return sp;
  };

  const { tags: baselineTags, dropped, added } = phdApplyOverwrites(placements, settings);
  if (dropped.length || Object.keys(added).length) {
    const overwrite = { ...(settings[PHD_OVERWRITE] || {}) };
    for (const name of dropped) delete overwrite[name];
    for (const name of Object.keys(added)) if (!(name in overwrite)) overwrite[name] = added[name];
    writeStore({ [PHD_OVERWRITE]: overwrite });
  }

  const send = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(detail) }));

  const SETTING_KEYS = ["megaStyle", "pauseColors", "showApngData", "apngFields", "hpStyle", "teraEffect", "teraCache", "teraCacheSize", "teraCacheClear"];
  let known = readStore();
  window.addEventListener("storage", (event) => {
    if (event.key !== STORE) return;
    const next = readStore();
    const changed = SETTING_KEYS.filter((key) => JSON.stringify(next[key]) !== JSON.stringify(known[key]));
    if ((next.localSourceOn !== known.localSourceOn) || (next.localSourceUrl !== known.localSourceUrl)) phdSetLocal(phdLocalFrom(next));
    known = next;
    if (!changed.length) return;
    const detail = {};
    for (const key of SETTING_KEYS) detail[key] = changed.includes(key) ? next[key] : undefined;
    send("phd-settings", detail);
  });

  document.addEventListener("phd-open-settings", () => window.open(at("ui/settings.html"), "_blank", "noopener"));

  document.addEventListener("phd-cache-index", (event) => {
    let detail;
    try { detail = JSON.parse(String(event.detail)); } catch (error) { return; }
    if (!detail || typeof detail.section !== "string" || !Array.isArray(detail.entries)) return;
    writeStore({ cacheIndex: { ...(readStore().cacheIndex || {}), [detail.section]: detail.entries } });
  });

  const PATCH_RETRY_MS = 2000;
  const patchTasks = new Map();
  const fetchAndStorePatch = (name, dir, tag, base) => {
    const key = `${name}:${tag}`;
    if (!patchTasks.has(key)) {
      const task = phdFetchPlacement(dir, tag).then((entry) => {
        if (entry) {
          const overwrite = readStore()[PHD_OVERWRITE] || {};
          overwrite[name] = { ...entry, base };
          writeStore({ [PHD_OVERWRITE]: overwrite });
        }
        return entry;
      }).catch(() => null);
      patchTasks.set(key, task);
      task.then((entry) => { if (!entry) setTimeout(() => patchTasks.delete(key), PATCH_RETRY_MS); });
    }
    return patchTasks.get(key);
  };

  document.addEventListener("phd-stale", async (event) => {
    let request;
    try { request = JSON.parse(String(event.detail)); } catch (error) { return; }
    const { name, dir, tag } = request || {};
    if (!/^[a-z0-9-]+$/.test(name) || !/^[1-9]\/\d{4}_[a-z0-9-]+$/.test(dir) || !/^[0-9a-f]{8}$/.test(tag)) return;
    const entry = await fetchAndStorePatch(name, dir, tag, baselineTags[name] || "");
    if (entry) placements[name] = entry;
    send("phd-patch", { name, entry: entry || null });
  });

  const durations = {};
  document.addEventListener("phd-duration-request", async (event) => {
    const url = String(event.detail);
    if (!(url in durations)) {
      try {
        durations[url] = apngDuration(await (await fetch(url)).arrayBuffer());
      } catch (error) { durations[url] = 2000; }
    }
    send("phd-duration", { url, ms: durations[url] });
  });

  const configs = {
    "ui/component.js": { ui, megaStyle: settings.megaStyle, pauseColors: settings.pauseColors },
    "ui/panels.js": { hpStyle: settings.hpStyle },
    "page.js": { size: 192, localSource: phdLocalFrom(settings), list, placements, doubles: layout && layout.doubles, hpBars: layout && layout.hpBars, lunge: moves && moves.lunge || [] },
    "tera.js": { teraTexture, bakeSource, teraEffect: settings.teraEffect !== false, teraCache: settings.teraCache !== false, teraCacheSize: settings.teraCacheSize, teraCacheClear: settings.teraCacheClear },
    "debug.js": { showApngData: settings.showApngData, apngFields: settings.apngFields }
  };
  for (const file of ["ui/component.js", "ui/ability.js", "page.js", "tera-bake.js", "tera.js", "ui/panels.js", "debug.js"]) {
    addScript(file, configs[file]).catch((error) => console.warn("[phd] failed to load", file, error));
  }
})().catch((error) => console.warn("[phd]", error));
