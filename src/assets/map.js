// The map of venues. MapLibre (in vendor) does the moving, zooming and lettering.
// The streets are a drawing kept with the site (map.json, made by
// tools/make-map.py), so nothing is asked of anyone else. It shows whichever
// venues the list is showing, one dot each.

/** Turns the file's steps from point to point back into points. */
export function points(steps) {
  const out = [];
  for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) out.push([x += steps[i], y += steps[i + 1]]);
  return out;
}
/** The middle of town: leaves out anything far from the rest, so one distant venue doesn't shrink everything. */
export function core(venues) {
  const mid = (key) => venues.map((v) => v[key]).sort((a, b) => a - b)[venues.length >> 1];
  const x = mid("x"), y = mid("y"), far = venues.map((v) => Math.hypot(v.x - x, v.y - y)), usual = [...far].sort((a, b) => a - b)[Math.floor(venues.length * 0.75)];
  return venues.filter((_, i) => far[i] <= Math.max(usual * 2.5, 2000));
}
/** The drawing as GeoJSON, which is what the map engine reads. */
export function shapes(data) {
  const spot = ([x, y]) => [data.at[0] + x / data.scale[0], data.at[1] - y / data.scale[1]], line = (steps) => points(steps).map(spot);
  const all = (list, make) => ({ type: "FeatureCollection", features: list.map(make) }), feature = (type, coordinates, properties = {}) => ({ type: "Feature", properties, geometry: { type, coordinates } });
  const area = (rings) => feature("Polygon", rings.map((r) => { const l = line(r); return [...l, l[0]]; }));
  return {
    box: [spot([data.box[0], data.box[3]]), spot([data.box[2], data.box[1]])],
    water: all(data.water, area), green: all(data.green, area), rail: all(data.rail, (s) => feature("LineString", line(s))),
    roads: all(data.roads, ([level, n, s]) => feature("LineString", line(s), { level, name: data.names[n] ?? "" })),
    flows: all(data.flows, ([name, s]) => feature("LineString", line(s), { name })),
    places: all(data.places, ([name, x, y]) => feature("Point", spot([x, y]), { name })),
  };
}

const COLOURS = {
  light: { land: "#f1f1ee", water: "#d3dde3", green: "#e6eadf", minor: "#fff", main: "#fff", rail: "#dcdcd8", place: "#85857f", street: "#85857f", wet: "#7892a1", name: "#141414" },
  dark: { land: "#191919", water: "#232d34", green: "#1c211b", minor: "#262626", main: "#323232", rail: "#242424", place: "#7c7c7c", street: "#848484", wet: "#6d8796", name: "#f0f0f0" },
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

function look(c, sources) {
  const grow = (...stops) => ["interpolate", ["exponential", 1.6], ["zoom"], ...stops], step = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
  const road = (level, from, tint, ...widths) => ({ id: `road-${level}`, type: "line", source: "roads", minzoom: from, filter: ["==", ["get", "level"], level], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": tint, "line-width": grow(...widths), "line-opacity": from ? step(from, 0, from + 0.8, 1) : 1 } });
  const words = (id, source, more, layout, paint, font = "Archivo Medium,Archivo") => ({ id, type: "symbol", source, ...more, layout: { "text-field": ["get", "name"], "text-font": [font], ...layout }, paint: { "text-halo-width": 1.6, "text-halo-color": c.land, ...paint } });
  const street = (level, from) => words(`street-${level}`, "roads", { minzoom: from, filter: ["all", ["==", ["get", "level"], level], ["!=", ["get", "name"], ""]] }, { "symbol-placement": "line", "symbol-spacing": 420, "text-size": 11.5, "text-max-angle": 25, "text-padding": 12 }, { "text-color": c.street });
  // Where a name may go beside its dot, the first that is free. An anchor is the side of the name that touches the dot.
  const beside = (...sides) => ["literal", [...sides, "top", "bottom"].flatMap((a) => [a, { left: [0.85, 0], right: [-0.85, 0], top: [0, 0.6], bottom: [0, -0.6] }[a]])];
  const name = { "text-size": step(12, 13, 16, 16), "text-max-width": 9, "text-line-height": 1.1, "text-padding": 3 }, bold = "Archivo Bold,Archivo";
  // The last to be drawn gets its place first, so names of venues win over names of places.
  return { version: 8, sources, layers: [
    { id: "land", type: "background", paint: { "background-color": c.land } },
    { id: "green", type: "fill", source: "green", paint: { "fill-color": c.green } },
    { id: "water", type: "fill", source: "water", paint: { "fill-color": c.water } },
    { id: "rail", type: "line", source: "rail", minzoom: 12.5, paint: { "line-color": c.rail, "line-width": 1 } },
    road(3, 15, c.minor, 15, 0.8, 18, 6), road(2, 12.8, c.minor, 13, 0.6, 15, 3, 18, 20), road(1, 0, c.main, 11, 0.6, 13, 1.4, 15, 5, 18, 30), road(0, 0, c.main, 11, 1, 13, 2.2, 15, 7, 18, 40),
    street(3, 16.5), street(2, 15.2), street(1, 14.4), street(0, 14),
    words("flow", "flows", { minzoom: 12.5 }, { "symbol-placement": "line", "symbol-spacing": 600, "text-size": 12, "text-max-angle": 30 }, { "text-color": c.wet, "text-halo-color": c.water }),
    words("place", "places", { maxzoom: 15.5 }, { "text-size": 12.5, "text-padding": 14, "text-max-width": 7 }, { "text-color": c.place }),
    words("name", "venues", {}, { ...name, "text-variable-anchor-offset": ["match", ["get", "side"], "west", beside("left"), "east", beside("right"), beside("left", "right")], "text-justify": "auto" }, { "text-color": c.name, "text-halo-width": 2 }, bold),
    { id: "dot", type: "symbol", source: "venues", layout: { "icon-image": ["get", "paper"], "icon-allow-overlap": true, "icon-padding": 1 } },
    { id: "dot-on", type: "symbol", source: "venues", filter: ["==", ["get", "id"], -1], layout: { "icon-image": ["get", "paper"], "icon-size": 1.5, "icon-allow-overlap": true, "icon-ignore-placement": true } },
    words("name-on", "venues", { filter: ["==", ["get", "id"], -1] }, { ...name, "text-anchor": "left", "text-offset": [1, 0], "text-max-width": 30, "text-allow-overlap": true, "text-ignore-placement": true }, { "text-color": c.name, "text-halo-width": 4 }, bold),
  ] };
}

export async function startMap(section, rows) {
  const { base } = document.body.dataset, box = section.querySelector(".map"), say = section.querySelector("[data-map-says]");
  const [engine, response] = await Promise.all([import("./vendor/maplibre.js"), fetch(`${base}assets/map.json`)]);
  if (!response.ok) throw new Error(`map.json: ${response.status}`);
  const data = await response.json(), { box: edge, ...drawn } = shapes(data);
  engine.setWorkerUrl(new URL("./vendor/maplibre-worker.js", import.meta.url).href);
  const venues = rows.filter((r) => r.dataset.at).map((row, id) => {
    const [lat, lng] = row.dataset.at.split(",").map(Number), pick = (s) => row.querySelector(s)?.textContent.trim() ?? "";
    return { id, row, lat, lng, x: (lng - data.at[0]) * data.scale[0], y: (data.at[1] - lat) * data.scale[1], name: row.dataset.name, href: row.querySelector("a").href, summary: pick(".row-sum"), note: [pick(".row-type"), pick(".row-area")].filter(Boolean).join(", "), paper: [...row.classList].find((c) => /^stock-\w+$/.test(c)) };
  });
  const seen = () => venues.filter((v) => !v.row.hidden);
  // On a phone, names out to the west go right of their dot, and names out to the east go left, so the edge of the map doesn't cut them off.
  const xs = core(venues).map((v) => v.x), west = Math.min(...xs), span = Math.max(...xs) - west;
  for (const v of venues) v.side = box.clientWidth >= 640 ? "" : v.x < west + span * 0.2 ? "west" : v.x > west + span * 0.72 ? "east" : "";
  const pinned = () => ({ type: "FeatureCollection", features: seen().map(({ id, name, paper, side, lng, lat }) => ({ type: "Feature", id, properties: { id, name, paper, side }, geometry: { type: "Point", coordinates: [lng, lat] } })) });
  const dark = matchMedia("(prefers-color-scheme: dark)"), tints = () => COLOURS[dark.matches ? "dark" : "light"];
  const style = () => look(tints(), Object.fromEntries(Object.entries({ ...drawn, venues: pinned() }).map(([k, d]) => [k, { type: "geojson", data: d, tolerance: 0.2 }])));
  const around = (list) => { const b = new engine.LngLatBounds(); for (const v of list) b.extend([v.lng, v.lat]); return b; };
  const room = () => ({ top: 46, bottom: 56, left: Math.min(110, box.clientWidth * 0.1), right: Math.min(110, box.clientWidth * 0.16) });
  const target = (list) => around(list.length === venues.length ? core(list) : list);

  // With the page to itself, a wheel or one finger moves the map. Anywhere else they must still scroll the page.
  const label = box.getAttribute("aria-label"), whole = box.classList.contains("whole"), start = seen();
  box.replaceChildren();
  const map = new engine.Map({
    container: box, style: style(), bounds: target(start.length ? start : venues), fitBoundsOptions: { padding: room(), maxZoom: 15.5 }, maxBounds: edge, maxZoom: 18, fadeDuration: 150,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false, cooperativeGestures: !whole,
    locale: { "CooperativeGesturesHandler.WindowsHelpText": "Hold Ctrl and scroll to zoom", "CooperativeGesturesHandler.MacHelpText": "Hold ⌘ and scroll to zoom", "CooperativeGesturesHandler.MobileHelpText": "Use two fingers to move the map" },
  });
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  // The canvas takes the keyboard from here on, so it carries the label too.
  for (const a of ["tabindex", "role", "aria-label"]) box.removeAttribute(a);
  map.getCanvas().setAttribute("aria-label", label);
  map.setMissingStyleImageResolver((id) => {
    if (!/^stock-\w+$/.test(id) || map.hasImage(id)) return;
    const ratio = 3, size = 17 * ratio, c = el("canvas"), pen = c.getContext("2d"), probe = el("i", id);
    c.width = c.height = size; section.append(probe);
    pen.arc(size / 2, size / 2, size / 2 - 1, 0, 7); pen.fillStyle = tints().land; pen.fill();
    pen.beginPath(); pen.arc(size / 2, size / 2, size / 2 - 2 * ratio, 0, 7); pen.fillStyle = getComputedStyle(probe).getPropertyValue("--paper"); pen.fill();
    probe.remove(); map.addImage(id, pen.getImageData(0, 0, size, size), { pixelRatio: ratio });
  });
  dark.addEventListener("change", () => { map.setStyle(style(), { diff: false }); map.once("styledata", light); });

  const tools = el("div", "map-tools");
  let aim = null; // quick presses add up instead of cutting each other short
  const zoom = (by) => { aim = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), (aim ?? map.getZoom()) + by)); map.easeTo({ zoom: aim, duration: 350 }); };
  for (const [name, text, by] of [["Zoom in", "+", 1], ["Zoom out", "−", -1]]) { const b = el("button", "", text); b.type = "button"; b.title = name; b.setAttribute("aria-label", name); b.addEventListener("click", () => zoom(by)); tools.append(b); }
  box.append(tools);

  /* Pointing at a dot, or its name, brings its name forward. Pressing it opens a card. */
  let open = null, over = null, card = null;
  const light = () => { const on = ["in", ["get", "id"], ["literal", [open?.id, over?.id].filter((n) => n !== undefined)]]; for (const l of ["dot-on", "name-on"]) if (map.getLayer(l)) map.setFilter(l, on); if (map.getLayer("name")) map.setFilter("name", ["!", on]); };
  const under = ({ x, y }, reach) => {
    const near = map.queryRenderedFeatures([[x - reach, y - reach], [x + reach, y + reach]], { layers: ["dot"] }).map((f) => venues[f.properties.id]).map((v) => { const p = map.project([v.lng, v.lat]); return { v, d: Math.hypot(p.x - x, p.y - y) }; }).sort((a, b) => a.d - b.d)[0];
    return near?.v ?? venues[map.queryRenderedFeatures([x, y], { layers: ["name-on", "name"] })[0]?.properties.id] ?? null;
  };
  const point = (v) => { if (v === over) return; over = v; map.getCanvas().style.cursor = v ? "pointer" : ""; light(); };
  map.on("mousemove", (e) => { if (map.getLayer("dot") && !map.isMoving()) point(under(e.point, 9)); });
  map.on("mouseout", () => point(null));
  map.on("click", (e) => { const v = under(e.point, matchMedia("(pointer: coarse)").matches ? 20 : 9); if (v) choose(v); else shut(); });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape" && card) { shut(); map.getCanvas().focus({ preventScroll: true }); } });

  function shut() { card?.box.remove(); card = null; if (open) { open = null; light(); } }
  const follow = () => { if (card?.on) { const p = map.project([card.on.lng, card.on.lat]); card.box.style.transform = `translate(${Math.round(p.x + card.dx)}px, ${Math.round(p.y + card.dy)}px)`; } };
  map.on("move", follow); map.on("resize", follow);
  function choose(v) {
    shut(); open = v; over = null; light();
    const c = el("div", `map-card stock ${v.paper}`), name = el("a", "map-name", v.name), acts = el("p", "map-acts"), page = el("a", "", "Open the page"), way = el("a", "", "Directions"), close = el("button", "map-shut", "×");
    name.href = page.href = v.href; way.href = `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}`; way.rel = "noopener"; way.target = "_blank";
    close.type = "button"; close.setAttribute("aria-label", "Close"); close.addEventListener("click", () => { shut(); map.getCanvas().focus({ preventScroll: true }); });
    c.setAttribute("role", "group"); c.setAttribute("aria-label", v.name);
    acts.append(page, way); c.append(close, el("p", "map-note", v.note), name, ...(v.summary ? [el("p", "map-sum", v.summary)] : []), acts);
    box.append(c); card = { box: c };
    // Beside the dot where there is room, along the bottom on a phone. The map slides just enough to show both.
    const wide = box.clientWidth, high = box.clientHeight, w = c.offsetWidth, h = c.offsetHeight, { x, y } = map.project([v.lng, v.lat]);
    if (wide < 640) { c.classList.add("low"); const free = high - c.offsetHeight; if (y > free - 50 || y < 40 || x < 30 || x > wide - 30) map.panTo([v.lng, v.lat], { offset: [0, free / 2 - high / 2], duration: 350 }); return; }
    Object.assign(card, { on: v, dx: x + w + 30 < wide - 70 ? 22 : -w - 22, dy: -Math.min(Math.max(y + h / 2 > high - 14 ? y + h - high + 14 : h / 2, 24), h - 24) });
    follow();
    const l = x + card.dx, t = y + card.dy, sx = l < 14 ? l - 14 : 0, sy = t < 14 ? t - 14 : t + h > high - 14 ? t + h - high + 14 : 0;
    if (sx || sy) map.panBy([sx, sy], { duration: 350 });
  }

  function tell() {
    const list = seen(), view = map.getBounds(), here = list.filter((v) => view.contains([v.lng, v.lat])).length;
    say.replaceChildren(!list.length ? "No venues match the filters. " : here === list.length ? `${here} ${here === 1 ? "venue" : "venues"} on the map. ` : `${here} of ${list.length} venues in view. `);
    if (here < list.length) { const all = el("button", "link", "Show them all"); all.type = "button"; all.addEventListener("click", () => map.fitBounds(around(seen()), { padding: room(), maxZoom: 15.5, duration: 500 })); say.append(all); }
  }
  map.on("moveend", () => { aim = null; tell(); });
  let before = start.map((v) => v.id).join();
  function refresh() {
    const list = seen(), now = list.map((v) => v.id).join();
    if (now === before) return;
    before = now; shut(); over = null;
    map.getSource("venues")?.setData(pinned());
    if (list.length) map.fitBounds(target(list), { padding: room(), maxZoom: 15.5, duration: 500 });
    tell();
  }
  tell();
  await map.once("load");
  refresh();
  return { refresh };
}
