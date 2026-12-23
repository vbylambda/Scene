// Page templates. Used by the build, and by the editor to show a page the
// moment it is saved. Everything here returns a string of HTML.
import { Marked } from "./vendor/marked.js";
import { FACT_GROUPS, GONE, SCALES, TYPES, filled, shownScore, typeName, typesOf } from "./schema.js";
import { byName, figures } from "./figures.js";
import { distanceText, nearestTo, similarTo } from "./similar.js";
import { countWords, layOut } from "./writing.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeLink = (u) => (/^(https?:|mailto:|[/#.]|[\w-]+(\/|$))/i.test(u ?? "") ? u : "#");
const num = (n) => Number(n).toLocaleString("en-GB");
/** A capacity as shown on the page: "600", or "c. 600" when it is approximate. Works for a venue or a room. */
export const capacityText = (x) => `${x.capacity_approx ? "c.\u00a0" : ""}${num(x.capacity)}`;
const money = (n) => `£${Number.isInteger(Number(n)) ? n : Number(n).toFixed(2)}`;
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

const marked = new Marked({
  gfm: true, breaks: true,
  renderer: {
    // Section titles are h2, so headings inside the writing start at h3.
    heading({ tokens, depth }) { const n = Math.min(6, Math.max(3, depth)); return `<h${n}>${this.parser.parseInline(tokens)}</h${n}>\n`; },
    html({ text }) { return esc(text); },
    link({ href, tokens }) { return `<a href="${esc(safeLink(href))}">${this.parser.parseInline(tokens)}</a>`; },
    image({ href, text }) { return `<img src="${esc(safeLink(href))}" alt="${esc(text)}" loading="lazy">`; },
  },
});
export const markdown = (text) => marked.parse(text);

/* ------------------------------------------------------------ the shell */

export function page({ site, base, title, description, body, path = "", type, script = "site.js" }) {
  const nav = [["venues/", "Venues"], ["desk/", "Desk"], ["numbers/", "Numbers"], ["about/", "About"]];
  const full = title ? `${title} · ${site.title}` : site.title;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'self'">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || site.tagline)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description || site.tagline)}">
<link rel="icon" href="${base}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${base}assets/style.css">
<script type="module" src="${base}assets/${script}"></script>
</head>
<body data-base="${esc(base)}" data-repo="${esc(site.repo)}" data-branch="${esc(site.branch)}"${type ? ` class="stock-${TYPES[type]}"` : ""}>
<a class="skip" href="#main">Skip to the page</a>
<header class="masthead">
  <a class="brand" href="${base}">${esc(site.title)}</a>
  <nav aria-label="Main">${nav.map(([to, label]) => `<a href="${base}${to}"${path.startsWith(to) ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
  <form class="find" role="search" action="${base}venues/"><input type="search" name="q" placeholder="Search" aria-label="Search venues, areas, and music" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="find-list"><ul id="find-list" role="listbox" aria-label="Suggestions" hidden></ul></form>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <p>${esc(site.title)}. ${esc(site.tagline)}</p>
  <p><a href="${base}edit/">Owner sign-in</a></p>
</footer>
</body>
</html>
`;
}
const editLink = (base, query, label = "Edit this page") => `<a class="edit-link" data-owner hidden href="${base}edit/?${query}">${label}</a>`;

/* --------------------------------------------------------------- venues */

const factText = (f, v) => {
  if (f.type === "yesno") return v ? "Yes" : "No";
  if (f.type === "list") return v.map(esc).join(", ");
  if (f.link) return `<a href="${esc(/^https?:/i.test(v) ? v : `https://${v}`)}" rel="noopener">${esc(String(v).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""))}</a>`;
  if (f.money) return money(v);
  return f.type === "number" ? num(v) : esc(v);
};
const entry = ({ entry_min: a, entry_max: b }) => {
  if (!filled(a) && !filled(b)) return null;
  if (!filled(b)) return a === 0 ? "Free" : `${money(a)} up`;
  if (!filled(a)) return `to ${money(b)}`;
  return a === b ? money(a) : `${a === 0 ? "Free" : money(a)}–${money(b).slice(a === 0 ? 0 : 1)}`;
};
export const wordsIn = (v, site) => layOut(v.writing, site.sections).reduce((n, s) => n + countWords(s.text), 0);

// Listings sites by name. Any other link goes by its address.
const LISTINGS = { "headfirstbristol.co.uk": "Headfirst", "skiddle.com": "Skiddle", "fixr.co": "FIXR", "fatsoma.com": "Fatsoma", "whatnightout.uk": "whatnightout", "designmynight.com": "DesignMyNight", "ra.co": "Resident Advisor", "dice.fm": "DICE", "instagram.com": "Instagram", "facebook.com": "Facebook" };
const hostOf = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : ""; } catch { return ""; } };
function whatsOn({ whats_on: url, website, status }) {
  const host = GONE.includes(status) ? "" : hostOf(url);
  if (!host) return "";
  const own = host === hostOf(/^https?:/i.test(website ?? "") ? website : `https://${website}`);
  return `<p class="whats-on"><a href="${esc(url)}" rel="noopener">What’s on <span>${own ? "via their website" : `via ${esc(LISTINGS[host] ?? host)}`}</span></a></p>`;
}

/** The end of a venue's page: others like it, and others close by. */
function moreVenues(v, venues, base) {
  const alike = similarTo(v, venues), near = nearestTo(v, venues), { area } = v.facts;
  const more = area && venues.filter((o) => o.facts.area === area).length > 1 ? `<p class="aside-note"><a href="${base}venues/?area=${encodeURIComponent(area)}">Everything in ${esc(area)}</a></p>` : "";
  const list = (title, items, note = "") => `<section class="wide"><h2>${title}</h2>${note}<ul class="more">${items.map(([o, note]) => `<li><a class="stock stock-${TYPES[o.facts.type]}" href="${base}venues/${o.slug}/"><b>${esc(o.facts.name)}</b><span>${esc(note)}</span></a></li>`).join("")}</ul>`;
  return (alike.length ? `${list("Similar venues", alike.map((x) => [x.venue, x.shared.join(", ")]), `<p class="more-note">Matched on scores and music. Each one shows what they have in common.</p>`)}</section>` : "")
    + (near.length ? `${list(near[0].metres < 1500 ? "Nearby" : "Nearest venues", near.map((x) => [x.venue, distanceText(x.metres)]))}${more}</section>` : "");
}

/** "Bigger than 11 of the 18 others with a known capacity." */
export function capacityLine(v, venues) {
  const others = venues.filter((o) => o.slug !== v.slug && o.facts.capacity);
  if (!v.facts.capacity || others.length < 3) return "";
  const smaller = others.filter((o) => o.facts.capacity < v.facts.capacity).length;
  if (smaller === others.length) return "The biggest here with a known capacity.";
  if (!others.some((o) => o.facts.capacity > v.facts.capacity) || smaller) return `Bigger than ${smaller} of the ${others.length} others with a known capacity.`;
  return `Smaller than or level with all ${others.length} others with a known capacity.`;
}

const headline = (f) => [
  [filled(f.capacity) && capacityText(f), "capacity"], [filled(f.room_count) && num(f.room_count), Number(f.room_count) === 1 ? "room" : "rooms"],
  [f.closing_time, "usually closes"], [entry(f), "entry"],
].filter(([v]) => filled(v) && v !== false);

const niceDate = (d) => {
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(d ?? "");
  if (!m) return esc(d);
  const month = m[2] && ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m[2] - 1];
  return [m[3] && Number(m[3]), month, m[1]].filter(Boolean).join(" ");
};

const scored = (facts) => SCALES.filter((s) => filled(facts.scales?.[s.key])).map((s) => ({ ...s, n: shownScore(s, facts.scales[s.key]) }));
const scoreLabel = (s) => `role="img" aria-label="${s.label}: ${s.n} out of 5, from ${s.low.toLowerCase()} to ${s.high.toLowerCase()}"`;
/** The scores as faders in the header. Only for a full set: a few on their own go in the side panel instead. */
const mixingDesk = (scores) => `<div class="desk" role="group" aria-label="What it’s like">${scores.map((s) => `<div class="fader" ${scoreLabel(s)}><span>${s.high}</span><span class="slot"><i style="bottom:${(s.n - 1) * 25}%">${s.n}</i></span><span>${s.low}</span><b>${s.label}</b></div>`).join("")}</div>`;

function factsPanel(v, venues, base) {
  const { facts } = v, size = capacityLine(v, venues);
  const groups = FACT_GROUPS.map((g) => {
    const rows = g.fields.filter((f) => !f.hidden && filled(facts[f.key]));
    if (!rows.length) return "";
    const map = g.title === "Where" && filled(facts.lat) && filled(facts.lng)
      ? `<p class="aside-note"><a href="https://www.openstreetmap.org/?mlat=${Number(facts.lat)}&amp;mlon=${Number(facts.lng)}#map=18/${Number(facts.lat)}/${Number(facts.lng)}" rel="noopener">See it on a map</a></p>` : "";
    return `<section class="facts"><h2>${g.title}</h2><dl>${rows.map((f) => `<div><dt>${f.label}</dt><dd>${f.key === "area" ? `<a href="${base}venues/?area=${encodeURIComponent(facts.area)}">${esc(facts.area)}</a>` : f.key === "capacity" ? capacityText(facts) : factText(f, facts[f.key])}</dd></div>`).join("")}</dl>${g.title === "The place" && size ? `<p class="aside-note">${size}</p>` : ""}${map}</section>`;
  });
  const scores = scored(facts);
  if (scores.length && scores.length < SCALES.length) groups.unshift(`<section class="facts scales"><h2>What it’s like</h2>${scores.map((s) => `<div class="scale" ${scoreLabel(s)}><b>${s.label}</b><span class="track">${[1, 2, 3, 4, 5].map((i) => `<i${i === s.n ? ' class="on"' : ""}></i>`).join("")}</span><span class="ends"><span>${s.low}</span><span>${s.high}</span></span></div>`).join("")}</section>`);
  return groups.join("");
}

const roomsTable = (rooms) => {
  const cols = [["capacity", "Capacity", (_, r) => capacityText(r)], ["ceiling_height", "Ceiling", (x) => `${num(x)} m`], ["floor", "Floor", esc], ["sound", "Sound system", esc]].filter(([k]) => rooms.some((r) => filled(r[k])));
  if (!cols.length && rooms.length < 2) return "";
  return `<div class="scroll"><table><thead><tr><th>Room</th>${cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${rooms.map((r) => `<tr><th scope="row">${esc(r.name)}</th>${cols.map(([k, , show]) => `<td>${filled(r[k]) ? show(r[k], r) : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
};

/** One section of writing, or for the owner only, its prompt and a link to write it. */
const writtenOr = (s, edit) => {
  if (s.text) return `<section>${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}${markdown(s.text)}</section>`;
  return s.prompt ? `<section class="blank" data-owner hidden><h2>${esc(s.heading)}</h2><p><a href="${edit}#s-${encodeURIComponent(s.heading)}">${esc(s.prompt)}</a></p></section>` : "";
};

/** photoUrl turns a photo's file name into an address; the editor passes its own for photos not yet published. */
export function venueBody({ v, venues, site, base, photoUrl = (file) => `${base}venues/${v.slug}/${encodeURIComponent(file)}` }) {
  const { facts } = v, edit = `venue=${v.slug}`;
  const sections = layOut(v.writing, site.sections);
  const written = sections.some((s) => s.text);
  const [cover, ...photos] = facts.photos ?? [];
  const figure = (p, cls = "") => `<figure${cls}><img src="${esc(photoUrl(p.file))}" alt="${esc(p.caption || `${facts.name}`)}" loading="lazy">${p.caption || p.credit ? `<figcaption>${esc(p.caption)}${p.credit ? ` <span>Photo: ${esc(p.credit)}</span>` : ""}</figcaption>` : ""}</figure>`;
  const top = headline(facts), scores = scored(facts), rooms = facts.rooms?.length ? roomsTable(facts.rooms) : "";
  const text = sections.map((s) => writtenOr(s, `${base}edit/?${edit}`)).join("");
  return `<article class="venue stock-${TYPES[facts.type]}${written ? "" : " unwritten"}">
<header class="stock stock-${TYPES[facts.type]}">
  <p class="crumb"><a href="${base}venues/">Venues</a> / <span>${typesOf(facts).map((t) => `<a href="${base}venues/?type=${encodeURIComponent(t)}">${esc(t)}</a>`).join(", ")}</span>${editLink(base, edit)}</p>
  <div class="lead"><div>
  <h1>${esc(facts.name)}</h1>
  ${facts.summary ? `<p class="summary">${esc(facts.summary)}</p>` : ""}
  ${facts.status && facts.status !== "Open" ? `<p class="status">${esc(facts.status)}</p>` : ""}
  ${top.length ? `<dl class="headline">${top.map(([n, l]) => `<div><dd>${esc(n)}</dd><dt>${l}</dt></div>`).join("")}</dl>` : ""}
  ${whatsOn(facts)}
  </div>${scores.length === SCALES.length ? `<div class="desk-side">${mixingDesk(scores)}${GONE.includes(facts.status) ? "" : `<p class="to-desk"><a href="${base}desk/?from=${v.slug}">Move these faders</a> to find somewhere like this, but different.</p>`}</div>` : ""}</div>
</header>
${cover ? figure(cover, ' class="cover"') : ""}
<div class="columns">
<div class="writing">${text}</div>
<aside class="panel" aria-label="Facts">${factsPanel(v, venues, base)}</aside>
</div>
${rooms ? `<section class="wide"><h2>Room by room</h2>${rooms}</section>` : ""}
${facts.history?.length ? `<section class="wide"><h2>History</h2><ol class="timeline">${facts.history.map((h) => `<li><time>${h.date ? niceDate(h.date) : "Undated"}</time><span>${esc(h.title)}</span></li>`).join("")}</ol></section>` : ""}
${photos.length ? `<section class="wide"><h2>Photos</h2><div class="photos">${photos.map((p) => figure(p)).join("")}</div></section>` : ""}
${moreVenues(v, venues, base)}
${facts.sources?.length ? `<details class="wide sources"><summary>Where the facts come from</summary>${facts.checked ? `<p>Last checked ${niceDate(facts.checked)}. Prices and hours change, so check with the venue.</p>` : ""}<ul>${facts.sources.map((s) => `<li>${/^https?:/i.test(s.url ?? "") ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title)}</li>`).join("")}</ul></details>` : ""}
</article>`;
}

/** Everything about a venue that the list's search looks through. */
const findText = (f) => [f.name, f.summary, f.area, f.address, ...(f.former_names ?? []), ...(f.nicknames ?? []), ...(f.tags ?? []), ...(f.genres ?? []), ...typesOf(f), ...typesOf(f).map((t) => typeName(t))].filter(Boolean).join(" ");
const row = (v, site, base) => {
  const f = v.facts, n = wordsIn(v, site);
  return `<li class="row stock-${TYPES[f.type]}"><a href="${base}venues/${v.slug}/"><span class="row-name">${esc(f.name)}</span>${f.summary ? `<span class="row-sum">${esc(f.summary)}</span>` : ""}</a>
<span class="row-type">${esc(typesOf(f).join(", "))}${f.status && f.status !== "Open" ? `, ${esc(f.status.toLowerCase())}` : ""}</span><span class="row-area">${esc(f.area ?? "")}</span><span class="row-cap">${f.capacity ? `${capacityText(f)}<small> cap.</small>` : ""}</span>
<span class="row-words" data-owner hidden>${n ? plural(n, "word") : "Not written yet"}</span></li>`;
};

const tally = (list) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0]));
const sorted = (venues) => [...venues].sort((a, b) => a.facts.name.replace(/^the /i, "").localeCompare(b.facts.name.replace(/^the /i, ""), "en-GB"));

/** One venue in the list: a big name with its line underneath, and the key facts on the right. */
const nameRow = (v, site, base) => {
  const f = v.facts, n = wordsIn(v, site), facts = [f.status && f.status !== "Open" && f.status, filled(f.closing_time) && `Closes ${f.closing_time}`, entry(f)].filter(Boolean);
  return `<li class="stock-${TYPES[f.type]}" data-name="${esc(f.name)}"${filled(f.lat) && filled(f.lng) ? ` data-at="${Number(f.lat)},${Number(f.lng)}"` : ""}>
<h2><a href="${base}venues/${v.slug}/">${esc(f.name)}</a></h2><p class="where"><span class="row-type">${esc(f.type)}</span>${f.area ? `, <span class="row-area">${esc(f.area)}</span>` : ""}</p>
<p class="row-sum">${esc(f.summary ?? "")}</p><p class="gist">${esc(facts.join(" · "))}<span data-owner hidden>${n ? plural(n, "word") : "Not written yet"}</span></p></li>`;
};

export function venuesBody({ venues, site, base }) {
  const all = sorted(venues), data = {
    scales: SCALES.map(({ key, label, low, high }) => ({ key, label, low, high })),
    groups: Object.fromEntries(Object.keys(TYPES).map((t) => [t, typeName(t)])),
    venues: all.map(({ facts: f }) => ({ find: findText(f), types: typesOf(f), area: f.area ?? "", music: f.genres ?? [], closes: f.closing_time, entry: f.entry_min, capacity: f.capacity, step: f.step_free, smoke: f.smoking_area, scores: Object.fromEntries(scored(f).map((s) => [s.key, s.n])) })),
  };
  return `<div class="wide top names-top"><h1>Venues</h1><p class="note"><span id="venues-say" aria-live="polite">${plural(venues.length, "venue")}</span></p><div class="views" role="group" aria-label="Show the venues as" hidden><button type="button" data-view="list" aria-pressed="true">List</button><button type="button" data-view="map" aria-pressed="false">Map</button></div>${editLink(base, "new", "Add a venue")}</div>
<div id="venues"><div class="sift" role="search" aria-label="Filter the venues" hidden><div class="wide"><div class="sift-line"></div><div class="sift-menu" id="sift-menu" hidden></div></div></div>
<ul class="wide names">${all.map((v) => nameRow(v, site, base)).join("\n")}</ul>
<p class="wide none" hidden>Nothing matches. <button type="button" class="link" data-clear>Clear the filters</button></p></div>
<script type="application/json" id="venues-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<section class="on-map" id="map" hidden><div class="map whole" tabindex="0" role="group" aria-label="Map of the venues in the list. Arrow keys move it, plus and minus zoom."></div>
<p class="map-says" data-map-says aria-live="polite"></p>
<p class="map-credit">Streets © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> contributors, <a href="https://overturemaps.org/" rel="noopener">Overture Maps Foundation</a></p></section>`;
}

/** What the search box at the top of every page looks through. */
export const searchIndex = (venues) => sorted(venues).map(({ slug, facts: f }) => ({ slug, name: f.name, paper: TYPES[f.type], types: typesOf(f), groups: typesOf(f).map((t) => typeName(t)), area: f.area, address: f.address, summary: f.summary, names: [...(f.former_names ?? []), ...(f.nicknames ?? [])], music: f.genres }));

/* ----------------------------------------------------- the other pages */

/** A venue on the home page's wall. The size of the name follows the capacity; without one it is set small. */
// Letters have a sliver of space on their left that grows with the size of the
// name. This is how much, in ems, so that names and areas share one left edge.
const inset = (name) => (/^[BDEFHIKLMNPRU]/i.test(name) ? 0.051 : /^[CGOQS\d]/i.test(name) ? 0.03 : /^[TZ]/i.test(name) ? 0.016 : 0);
const flyer = ({ slug, facts: f }, base) => `<li class="stock stock-${TYPES[f.type]}" data-type="${esc(f.type)}" style="--size:${(1.15 + 5.1 * Math.sqrt(Math.min(f.capacity || 150, 5000) / 4350)).toFixed(2)};--inset:${inset(f.name)}"><a href="${base}venues/${slug}/"><b>${esc(f.name)}</b><span>${esc(f.area ?? "")}</span></a></li>`;

export function homeBody({ venues, site, base, text }) {
  const types = Object.keys(TYPES).map((t) => [t, venues.filter((v) => v.facts.type === t).length]).filter(([, n]) => n);
  const latest = venues.filter((v) => v.facts.updated && wordsIn(v, site)).sort((a, b) => b.facts.updated.localeCompare(a.facts.updated)).slice(0, 5);
  return `<div class="wide home-top"><div><h1>${esc(site.tagline)}</h1>${editLink(base, "page=home")}</div>
${proseBlock(text, base, "home", "Write an introduction: what this site is, who it is for, and where to start.")}</div>
<section aria-label="Every venue">
<div class="wide key" role="group" aria-label="Pick out a type">${types.map(([t, n]) => `<button type="button" class="stock stock-${TYPES[t]}" data-pick="${esc(t)}" aria-pressed="false">${esc(typeName(t, n))} <span>${n}</span></button>`).join("")}</div>
<ul class="wall">${sorted(venues).map((v) => flyer(v, base)).join("\n")}</ul>
<p class="wide wall-note">The bigger the name, the bigger the venue.</p></section>
${latest.length ? `<section class="wide"><h2>Latest writing</h2><ul class="rows">${latest.map((v) => row(v, site, base)).join("\n")}</ul></section>` : ""}
<section class="wide"><h2>By area</h2><ul class="areas">${tally(venues.map((v) => v.facts.area).filter(Boolean)).map(([a, n]) => `<li><a href="${base}venues/?area=${encodeURIComponent(a)}">${esc(a)}</a> <span>${n}</span></li>`).join("")}</ul></section>`;
}
const proseBlock = (text, base, name, prompt) => {
  const md = text.replace(/<!--[\s\S]*?-->/g, "").trim();
  return md ? `<div class="prose wide">${markdown(md)}</div>` : `<div class="prose wide blank" data-owner hidden><p><a href="${base}edit/?page=${name}">${prompt}</a></p></div>`;
};
/** About is written in sections, like a venue: visitors see the ones with something in them, and the owner sees prompts for the rest. */
export const aboutBody = ({ site, base, text }) => `<div class="wide top"><h1>About</h1>${editLink(base, "page=about")}</div>
<div class="wide"><div class="writing">${layOut(text, site.about ?? []).map((s) => writtenOr(s, `${base}edit/?page=about`)).join("")}</div></div>`;

const venueLink = (v, base) => `<a href="${base}venues/${v.slug}/">${esc(v.facts.name)}</a>`;
const colour = (v) => `stock-${TYPES[v.facts.type]}`;
const optionsOf = (venues) => byName(venues).map((v) => `<option value="${v.slug}">${esc(v.facts.name)}</option>`).join("");
const going = (venues) => venues.filter((v) => !GONE.includes(v.facts.status));

/** The Desk: faders to set, filled in and answered by assets/desk.js. */
export function deskBody({ venues, base }) {
  const all = going(venues), genres = [...new Set(all.flatMap((v) => v.facts.genres ?? []))].sort((a, b) => a.localeCompare(b, "en-GB"));
  const data = { base, venues: all.map((v) => ({ slug: v.slug, name: v.facts.name, summary: v.facts.summary, colour: TYPES[v.facts.type], genres: v.facts.genres ?? [], scores: Object.fromEntries(scored(v.facts).map((s) => [s.key, s.n])) })) };
  return `<section class="stock stock-place band mix">
<div class="tools"><label>Start from<select id="from"><option value="">A blank desk</option>${optionsOf(all.filter((v) => scored(v.facts).length === SCALES.length))}</select></label><label>Playing<select id="music"><option value="">Any music</option>${genres.map((g) => `<option>${esc(g)}</option>`).join("")}</select></label><button type="button" id="random">Random</button><button type="button" id="clear">Clear</button></div>
<div class="board"><div class="desk" role="group" aria-label="The night you want">${SCALES.map((s) => `<div class="fader any" data-k="${s.key}"><span>${s.high}</span><span class="slot"><u hidden></u><em hidden></em><input type="range" min="1" max="5" step="1" aria-label="${s.label}, from ${s.low.toLowerCase()} to ${s.high.toLowerCase()}"><i style="bottom:50%"></i></span><span>${s.low}</span><b>${s.label}</b><button type="button" aria-label="Any ${s.label.toLowerCase()}">Any</button></div>`).join("")}</div>
<div class="best" id="best" aria-live="polite"><h1>Desk</h1><noscript><p class="summary">The desk needs JavaScript. <a href="${base}venues/">See every venue</a> instead.</p></noscript></div></div></section>
<section class="wide" id="others"><h2>Everywhere else</h2><p class="note">The bigger the name, the closer the fit.</p><ul class="fits"></ul><p class="note" id="unscored"></p></section>
<script type="application/json" id="desk-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

/** Numbers, in order. The figures themselves are in figures.js. */
export function numbersBody({ venues, base }) {
  const all = going(venues), list = figures(all), byType = byName(all).sort((a, b) => a.facts.type.localeCompare(b.facts.type));
  const sized = all.filter((v) => v.facts.capacity).sort((a, b) => b.facts.capacity - a.facts.capacity || a.facts.name.localeCompare(b.facts.name));
  const sum = (vs) => vs.reduce((n, v) => n + v.facts.capacity, 0), total = (vs) => capacityText({ capacity: sum(vs), capacity_approx: vs.some((v) => v.facts.capacity_approx) });
  const kinds = tally(sized.map((v) => v.facts.type)).map(([type]) => [type, sized.filter((v) => v.facts.type === type)]).sort((a, b) => sum(b[1]) - sum(a[1]));
  const who = ({ who: w, list: names }) => (names ? `<p>${names.map((a) => `<a href="${base}venues/?area=${encodeURIComponent(a)}">${esc(a)}</a>`).join(", ")}</p>` : w.length === all.length ? "" : w.length <= 3 ? `<p>${w.map((v) => venueLink(v, base)).join(w.length === 2 ? " and " : ", ")}</p>` : `<details><summary>Which ones?</summary><p>${w.map((v) => venueLink(v, base)).join(", ")}</p></details>`);
  const blocks = (w) => `<span class="blocks" aria-hidden="true">${byType.map((v) => `<i class="${w.includes(v) ? colour(v) : "out"}" data-v="${v.slug}" title="${esc(v.facts.name)}"></i>`).join("")}</span>`;
  const look = (x) => (x.blocks ? `counted${x.who.length > 9 ? " broad" : ""}` : x.who.length ? `stock ${colour(x.who[0])}` : "counted");
  return `<div class="wide top count-top"><div><h1>Numbers</h1>${sized.length ? `<p class="note">In order, from 0 to ${num(sum(sized))}.</p>` : ""}</div><label hidden>Follow a venue<select id="follow"><option value="">Nobody in particular</option>${optionsOf(all)}</select></label></div>
<p class="wide note" id="followed" aria-live="polite"></p>
<ol class="wide figures">${list.map((x) => `<li class="figure ${look(x)}" data-who="${x.who.map((v) => v.slug).join(" ")}"><strong>${esc(x.shown)}${x.unit ? `<small>${x.unit}</small>` : ""}</strong><b>${esc(x.text)}</b>${x.note ? `<p>${esc(x.note)}</p>` : ""}${x.blocks ? blocks(x.who) : ""}${who(x)}</li>`).join("\n")}</ol>
${sized.length ? `<section class="stock band finale"><strong>${total(sized)}</strong><b>people, if everywhere filled up at once</b><p class="says" id="says"></p><div class="room" id="room">${kinds.flatMap(([, vs]) => vs).map((v) => `<a class="${colour(v)}" data-v="${v.slug}" data-size="${esc(v.facts.capacity)}" href="${base}venues/${v.slug}/" aria-label="${esc(v.facts.name)}, ${capacityText(v.facts)}"><b>${esc(v.facts.name)}</b><span>${capacityText(v.facts)}</span></a>`).join("")}</div><ul class="sides">${kinds.map(([type, vs]) => `<li class="stock-${TYPES[type]}"><b>${total(vs)}</b> in ${typeName(type, vs.length).toLowerCase()}</li>`).join("")}</ul></section>` : ""}
<div class="wide"><p class="note count-note">Counted from the facts on each venue’s page. Blanks are left out, never counted as a no. “c.” marks an approximate figure.</p></div>`;
}
