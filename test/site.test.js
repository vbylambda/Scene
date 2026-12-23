import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build, loadVenues } from "../src/build.js";
import { Conflict, github } from "../src/github.js";
import { mergeVenue, readSceneFile } from "../src/import.js";
import { core, points, shapes } from "../src/assets/map.js";
import { suggest } from "../src/assets/search.js";
import { closest, differs } from "../src/assets/desk.js";
import { pack } from "../src/assets/numbers.js";
import { fromAddress, hours, inOrder, nothing, passes, toAddress } from "../src/assets/venues.js";
import { rowsOf } from "../src/assets/wall.js";
import { aboutBody, capacityLine, capacityText, deskBody, homeBody, markdown, numbersBody, searchIndex, venueBody, venuesBody } from "../src/render.js";
import { figures } from "../src/figures.js";
import { distanceText, nearestTo, similarTo } from "../src/similar.js";
import { slugify, typesOf, withTypesNow } from "../src/schema.js";
import { layOut, parseWriting, toMarkdown } from "../src/writing.js";
import { fakeGithub } from "./fake-github.js";

const SECTIONS = [{ heading: "Overview", prompt: "What is it?" }, { heading: "Sound", prompt: "How does it sound?" }];

test("an empty skeleton has headings and prompts, and reads back as empty", () => {
  const md = toMarkdown(layOut("", SECTIONS));
  assert.match(md, /## Overview\n\n<!-- What is it\? -->/);
  assert.deepEqual(layOut(md, SECTIONS).map((s) => s.text), ["", ""]);
});
test("writing survives being saved and opened, including extra sections, stray text and code", () => {
  const md = "Loose opening.\n\n## Sound\n\nLoud.\n\n### Main room\n\nLouder.\n\n```\n## not a heading\n```\n\n## Ghosts\n\nTwo.";
  const once = layOut(md, SECTIONS), again = layOut(toMarkdown(once), SECTIONS);
  assert.deepEqual(again, once);
  assert.equal(once[0].text, "Loose opening.");
  assert.equal(once.at(-1).heading, "Ghosts");
  assert.match(once.find((s) => s.heading === "Sound").text, /## not a heading/);
  assert.equal(parseWriting("## a\r\n\r\nb").at(0).text, "b");
});
test("written text can't run code on the page", () => {
  const out = markdown('<script>alert(1)</script> [x](javascript:alert) <img src=x onerror=alert(1)> ![y](javascript:y)');
  assert.doesNotMatch(out, /<script|="javascript|<img src=x/);
  const v = { slug: "x", facts: { name: "<b>X</b>", type: "Nightclub", website: "javascript:alert(1)" }, writing: "" };
  assert.doesNotMatch(venueBody({ v, venues: [v], site: { sections: SECTIONS }, base: "/" }), /<b>X|href="javascript/);
});
test("names become addresses", () => {
  assert.equal(slugify("The Mothers' Ruin"), "the-mothers-ruin");
  assert.equal(slugify("Café & Bar"), "cafe-and-bar");
});
test("the capacity sentence counts only known capacities", () => {
  const v = (slug, capacity) => ({ slug, facts: { capacity } }), all = [v("a", 100), v("b", 200), v("c", 300), v("d", 400), v("e")];
  assert.equal(capacityLine(all[1], all), "Bigger than 1 of the 3 others with a known capacity.");
  assert.equal(capacityLine(all[3], all), "The biggest here with a known capacity.");
  assert.equal(capacityLine(all[4], all), "");
});

const scene = JSON.stringify({ format: "scene-import", version: 1, checked: "2026-12-22", sources: { a: { url: "https://a.example/", title: "A" } }, crews: [{ name: "Crew" }], spaces: [{
  name: "Test Room", type: "Club", notes: "Note.", values: { capacity: { value: 200, source: "a", confidence: "likely" }, status: { value: "Open", confidence: "rumour" }, yard: { value: false, confidence: "confirmed" }, queue: { value: "Along the wall", confidence: "confirmed" }, scale_light: { value: 2, confidence: "likely" } },
  rooms: [{ values: { genres_hosted: { value: ["Techno"], confidence: "likely" }, ceiling_height: { value: 2.4, confidence: "likely" }, booth: { value: "Corner", confidence: "likely" } }, systems: [{ name: "Rig", maker: "Maker" }] }], history: [{ kind: "opening", date: "2001", title: "Opened", source: "a" }],
}] });
test("a file from the Scene app keeps facts as facts, and doubts and prose as notes", () => {
  const [v] = readSceneFile(scene);
  assert.equal(v.facts.capacity, 200); assert.equal(v.facts.yard, false); assert.equal(v.facts.status, undefined);
  assert.deepEqual(v.facts.genres, ["Techno"]); assert.deepEqual(v.facts.scales, { light: 2 });
  assert.deepEqual(v.facts.rooms, [{ name: "Main room", ceiling_height: 2.4, sound: "Maker" }]);
  assert.deepEqual(v.facts.sources, [{ title: "A", url: "https://a.example/" }]);
  assert.match(v.notes, /Note\.[\s\S]*Queue: Along the wall/); assert.match(v.notes, /Status: Open \(unconfirmed\)/); assert.match(v.notes, /Booth: Corner/);
  assert.throws(() => readSceneFile("{}"), /isn’t a Scene export/);
});
test("importing never changes what is already there", () => {
  const [v] = readSceneFile(scene), mine = { facts: { name: "Test Room", type: "Basement", capacity: 150, yard: false, scales: { light: 5 } }, notes: "Mine" };
  const out = mergeVenue(mine, v);
  assert.equal(out.facts.capacity, 150); assert.equal(out.facts.type, "Basement"); assert.equal(out.facts.scales.light, 5); assert.equal(out.notes, "Mine");
  assert.deepEqual(out.facts.genres, ["Techno"]);
  assert.equal(mergeVenue({ facts: { name: "Test Room", type: "Boat" } }, v).facts.type, "Nightclub");
});

const api = (gh, token = "good") => github({ repo: "a/b", branch: "main", token, fetch: gh.fetch });
test("a save is one commit, keeps other files, and handles accents, pictures and deleting", async () => {
  const gh = fakeGithub({ "a.txt": "é", "b.txt": "b", "c.txt": "c" }), g = api(gh), snap = await g.snapshot();
  assert.equal(await g.readBlob(snap.files.get("a.txt")), "é");
  const before = gh.commits.size;
  await g.save({ "a.txt": "ü", "p.jpg": { base64: Buffer.from([1, 2, 255]).toString("base64") }, "c.txt": null, "missing.txt": null }, "Edit", { "a.txt": snap.files.get("a.txt") });
  assert.equal(gh.commits.size, before + 1);
  assert.equal(gh.text("a.txt"), "ü"); assert.equal(gh.text("b.txt"), "b"); assert.equal(gh.text("c.txt"), undefined); assert.deepEqual([...gh.files()["p.jpg"]], [1, 2, 255]);
});
test("a page changed elsewhere is never overwritten, but a change to another page is no obstacle", async () => {
  const gh = fakeGithub({ "a.txt": "1", "b.txt": "1" }), g = api(gh), seen = { "a.txt": (await g.snapshot()).files.get("a.txt") };
  gh.beforeRef = () => { gh.beforeRef = null; gh.elsewhere("b.txt", "2"); };
  await g.save({ "a.txt": "mine" }, "Edit", seen);
  assert.equal(gh.text("a.txt"), "mine"); assert.equal(gh.text("b.txt"), "2");
  await assert.rejects(g.save({ "a.txt": "older" }, "Edit", seen), Conflict);
  assert.equal(gh.text("a.txt"), "mine");
});
test("a wrong key can't save", async () => { await assert.rejects(api(fakeGithub({}), "bad").check(), /didn’t accept the key/); });

test("the whole site builds, and every link inside it works", async () => {
  const out = await mkdtemp(join(tmpdir(), "scene-"));
  try {
    await build({ out, base: "/Scene/" });
    const venues = await loadVenues(), pages = ["", "venues/", "desk/", "numbers/", "about/", "edit/", ...venues.map((v) => `venues/${v.slug}/`)];
    const links = new Set();
    for (const p of pages) {
      const html = await readFile(join(out, p, "index.html"), "utf8");
      assert.doesNotMatch(html, /undefined|\[object|NaN/, p);
      for (const [, h] of html.matchAll(/(?:href|src)="(\/[^"?#]*)/g)) links.add(h);
    }
    for (const l of links) { assert.ok(l.startsWith("/Scene/"), l); await readFile(join(out, l.slice(7), l.endsWith("/") ? "index.html" : "")); }
  } finally { await rm(out, { recursive: true, force: true }); }
});

test("an approximate capacity shows as c. everywhere, and still counts as a number", () => {
  const v = (slug, capacity, capacity_approx) => ({ slug, writing: "", facts: { name: slug, type: "Nightclub", capacity, capacity_approx, rooms: [{ name: "Main", capacity, capacity_approx }, { name: "Bar" }] } });
  const venues = [v("rough", 1200, true), v("firm", 600)], site = { sections: [] };
  assert.equal(capacityText(venues[0].facts), "c.\u00a01,200"); assert.equal(capacityText(venues[1].facts), "600");
  const page = venueBody({ v: venues[0], venues, site, base: "/" });
  assert.equal(page.split("c.\u00a01,200").length - 1, 3); assert.doesNotMatch(page, /approximate/i);
  assert.doesNotMatch(venueBody({ v: venues[1], venues, site, base: "/" }), /c\.\u00a0/);
  const numbers = numbersBody({ venues, base: "/" });
  assert.match(numbers, /c\.\u00a01,800/); assert.match(numbers, /<span>c\.\u00a01,200<\/span>/); assert.match(numbers, /<span>600<\/span>/); assert.doesNotMatch(numbers, /NaN/);
});

test("an imported approximate mark never lands on a capacity already here", () => {
  const [v] = readSceneFile(scene);
  assert.equal(v.facts.capacity_approx, true);
  assert.equal(mergeVenue({ facts: { name: "Test Room", type: "Club", summary: "x", capacity: 150 }, notes: "" }, v).facts.capacity_approx, undefined);
  assert.equal(mergeVenue({ facts: { name: "Test Room", type: "Club", summary: "x" }, notes: "" }, v).facts.capacity_approx, true);
});

test("a full set of scores is a mixing desk in the header, and an incomplete one goes in the side panel", () => {
  const show = (scales) => { const v = { slug: "x", writing: "", facts: { name: "X", type: "Nightclub", scales } }; return venueBody({ v, venues: [v], site: { sections: [] }, base: "/" }); };
  const all = { light: 1, space: 1, finish: 3, sound: 5, mood: 4, discovery: 5 }, full = show(all);
  assert.match(full, /class="desk"/); assert.doesNotMatch(full, /class="scale"/);
  // Stored as 1 for packed and 5 for barely known, but shown with Packed and Famous at the top.
  assert.match(full, /Space: 5 out of 5, from roomy to packed/); assert.match(full, /Discovery: 1 out of 5, from hidden to famous/); assert.match(full, /Light: 1 out of 5/);
  const part = show({ ...all, sound: undefined });
  assert.doesNotMatch(part, /class="desk"/); assert.equal(part.split('class="scale"').length - 1, 5);
  assert.doesNotMatch(show(undefined), /class="desk"|class="scale"/);
});

test("a venue in several categories shows in each but counts once, and old names still work", () => {
  const facts = withTypesNow({ name: "Ship", type: "Club", other_types: ["Boat", "Bar", "Nightclub", "Nonsense"] });
  assert.deepEqual(typesOf(facts), ["Nightclub", "Boat", "Late bar"]);
  assert.deepEqual(withTypesNow({ name: "Plain", type: "Pub or back room" }), { name: "Plain", type: "Pub" });
  const v = { slug: "ship", writing: "", facts }, venues = [v, { slug: "pub", writing: "", facts: { name: "Pub", type: "Pub", other_types: ["Nightclub"] } }], site = { sections: [], tagline: "" };
  for (const t of ["Nightclub", "Boat", "Late%20bar"]) assert.ok(venueBody({ v, venues, site, base: "/" }).includes(`/venues/?type=${t}"`), t);
  assert.ok(venuesBody({ venues, site, base: "/" }).includes('"types":["Nightclub","Boat","Late bar"]'));
  const home = homeBody({ venues, site, base: "/", text: "" });
  assert.ok(home.includes("Nightclub <span>1</span>")); assert.equal(home.split('data-type="Nightclub"').length - 1, 1);
  assert.deepEqual(figures(venues).find((x) => x.text === "boat").who, [v]);
});

test("category names are plural for groups and counts, and links keep the plain name", () => {
  const pub = (slug) => ({ slug, writing: "", facts: { name: slug, type: "Pub", other_types: ["Outdoor"] } }), venues = [pub("a"), pub("b")], site = { sections: [], tagline: "" };
  assert.ok(homeBody({ venues, site, base: "/", text: "" }).includes("Pubs <span>2</span>"));
  venues.forEach((v) => { v.facts.capacity = 100; }); assert.match(numbersBody({ venues, base: "/" }), /<b>200<.b> in pubs</);
  const list = venuesBody({ venues, site, base: "/" });
  assert.ok(list.includes('"Pub":"Pubs"')); assert.ok(list.includes('"Outdoor":"Outdoor"')); assert.ok(list.includes('<span class="row-type">Pub</span>'));
  for (const q of ["pub", "pubs"]) { const s = suggest(searchIndex(venues), q).find((x) => x.kind === "type"); assert.deepEqual([s.label, s.value], ["Pubs", "Pub"]); }
});

test("the wall fills its rows without dropping or reordering a venue", () => {
  const boxes = [100, 260, 140, 90, 400, 120, 180, 75].map((n) => ({ narrow: n, wide: n * 1.5 }));
  const rows = rowsOf(boxes, 500, 4);
  assert.deepEqual(rows.flatMap((r) => boxes.slice(r.start, r.end)), boxes);
  for (const { start, end, fill } of rows) {
    const width = boxes.slice(start, end).reduce((n, b) => n + b.narrow + (b.wide - b.narrow) * fill, (end - start - 1) * 4);
    assert.ok(fill === 1 ? width <= 500 : Math.abs(width - 500) < 0.01, `${width}`);
  }
  assert.deepEqual(rowsOf([{ narrow: 900, wide: 1200 }], 300, 4), [{ start: 0, end: 1, fill: 0 }]);
});

test("search finds venues by name, old name and slip of the finger, and offers filters", () => {
  const venue = (slug, facts) => ({ slug, writing: "", facts: { name: slug, type: "Nightclub", ...facts } });
  const index = searchIndex([venue("thekla", { name: "Thekla", area: "Harbourside", genres: ["Techno"] }), venue("the-crown", { name: "The Crown", type: "Pub", area: "Old City", former_names: ["Death Disco"] }), venue("ruin", { name: "The Mothers' Ruin", area: "Old City" })]);
  const labels = (q) => suggest(index, q).map((s) => s.label);
  assert.deepEqual(labels("crown"), ["The Crown"]); assert.deepEqual(labels("mothers ruin"), ["The Mothers' Ruin"]);
  assert.match(suggest(index, "death")[0].note, /Death Disco/);
  assert.equal(suggest(index, "old c")[0].kind, "area"); assert.equal(suggest(index, "techno")[0].kind, "music"); assert.equal(suggest(index, "pub")[0].kind, "type");
  assert.deepEqual(labels("thelka"), ["Thekla"]); assert.equal(suggest(index, "thelka")[0].guess, true);
  assert.deepEqual(labels("zzzzzz"), []); assert.deepEqual(labels("  "), []);
});
test("the map's land is land and its water is water", async () => {
  // Fixed places, not the venues: a new venue off the map must never stop the site publishing.
  const map = JSON.parse(await readFile(new URL("../src/assets/map.json", import.meta.url), "utf8"));
  const inside = (rings, x, y) => rings.reduce((odd, ring) => { const p = points(ring); p.forEach(([ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd; }); return odd; }, false);
  const wet = (lat, lng) => map.water.some((w) => inside(w, (lng - map.at[0]) * map.scale[0], (map.at[1] - lat) * map.scale[1]));
  assert.equal(wet(51.4522, -2.5894), false, "Redcliffe, with the harbour all round it"); assert.equal(wet(51.4637, -2.5899), false, "Stokes Croft"); assert.equal(wet(51.4500, -2.5978), true, "the Floating Harbour");
});
test("venues close together share a marker, and a distant one doesn't stretch the first view", () => {
  const town = [0, 100, 200, 300, 400].map((x) => ({ x, y: 0 }));
  assert.equal(core([...town, { x: 9000, y: 0 }]).length, 5); assert.equal(core(town).length, 5);
});
test("similar venues go by scores and music, and never include a closed venue or the page itself", () => {
  const v = (slug, scales, genres, more) => ({ slug, writing: "", facts: { name: slug, type: "Nightclub", scales, genres, ...more } });
  const dark = { light: 1, space: 1, finish: 1, sound: 5, mood: 5, discovery: 3 }, bright = { light: 5, space: 5, finish: 5, sound: 1, mood: 1, discovery: 3 };
  const me = v("me", dark, ["Techno"]), all = [me, v("twin", dark, ["Techno"]), v("opposite", bright, ["Pop"]), v("shut", dark, ["Techno"], { status: "Closed" }), v("unscored", undefined, ["Techno"]), v("blank")];
  const out = similarTo(me, all);
  assert.deepEqual(out.map((x) => x.venue.slug), ["twin", "unscored"]);
  assert.deepEqual(out[0].shared, ["Dark", "Packed", "Raw", "Superb sound", "Party mood", "Techno"]);
  assert.deepEqual(out[1].shared, ["Techno"]);
  assert.deepEqual(similarTo(v("blank"), all), []);
});
test("nearby venues are the closest first, with rough distances", () => {
  const v = (slug, lat, lng, status) => ({ slug, facts: { name: slug, lat, lng, status } });
  const me = v("me", 51.45, -2.6), all = [me, v("far", 51.47, -2.6), v("near", 51.4527, -2.6), v("shut", 51.45, -2.6, "Demolished"), v("nowhere")];
  assert.deepEqual(nearestTo(me, all).map((x) => [x.venue.slug, distanceText(x.metres)]), [["near", "About 300 m away"], ["far", "About 2.2 km away"]]);
  assert.deepEqual(nearestTo(v("nowhere"), all), []);
});
test("the What’s on link names where it goes, and is left off when it can’t be used", () => {
  const show = (facts) => { const v = { slug: "x", writing: "", facts: { name: "X", type: "Pub", ...facts } }; return venueBody({ v, venues: [v], site: { sections: [] }, base: "/" }); };
  assert.match(show({ whats_on: "https://www.headfirstbristol.co.uk/whats-on/x" }), /href="https:\/\/www\.headfirstbristol\.co\.uk\/whats-on\/x"[^>]*>What’s on <span>via Headfirst</);
  assert.match(show({ whats_on: "https://x.example/whats-on", website: "www.x.example" }), /via their website/);
  for (const bad of [{}, { whats_on: "javascript:alert(1)" }, { whats_on: "nonsense" }, { whats_on: "https://x.example/", status: "Closed" }]) assert.doesNotMatch(show(bad), /whats-on|javascript/);
});
test("empty parts of the About page are prompts for the owner only", () => {
  const site = { about: SECTIONS }, html = aboutBody({ site, base: "/", text: "## Overview\n\nHello.\n\n## Sound\n\n<!-- How does it sound? -->\n" });
  assert.match(html, /<section><h2>Overview<\/h2><p>Hello/);
  assert.match(html, /<section class="blank" data-owner hidden><h2>Sound<\/h2><p><a href="\/edit\/\?page=about#s-Sound">/);
});

const at = (slug, light, sound, genres = ["Techno"]) => ({ slug, name: slug, genres, scores: { ...(light && { light }), ...(sound && { sound }) } });
test("the desk ranks by the faders that are set, and names venues it can't place instead of guessing", () => {
  const venues = [at("bright", 5, 5), at("dark", 1, 4), at("half", 1), at("folk", 1, 5, ["Folk"])], names = (x) => x.map((r) => (r.v ?? r).slug);
  const both = closest(venues, { light: 1, sound: 5 });
  assert.deepEqual(names(both.list), ["folk", "dark", "bright"]); assert.deepEqual(names(both.missing), ["half"]);
  assert.deepEqual(names(closest(venues, { light: 1, sound: null }).list), ["dark", "folk", "half", "bright"]);
  assert.deepEqual(names(closest(venues, { light: 1, sound: 5 }, { music: "Techno", not: "dark" }).list), ["bright"]);
  assert.deepEqual(differs({ light: 1, sound: 5 }, { light: 4, sound: 4 }), ["brighter", "a bit weaker on sound"]);
});
test("the desk page can't be broken by what is typed into a venue, and leaves out closed ones", () => {
  const venue = (slug, facts) => ({ slug, writing: "", facts: { name: slug, type: "Pub", ...facts } });
  const html = deskBody({ venues: [venue("a", { summary: "</script><b>x" }), venue("gone", { status: "Closed" })], base: "/" });
  assert.equal(html.split("</script>").length, 2); assert.doesNotMatch(html, /gone/);
  assert.equal(JSON.parse(/id="desk-data">(.*)<\/script>/.exec(html)[1]).venues[0].summary, "</script><b>x");
});
test("figures run in order, share a tie, and cope with very little to go on", () => {
  const venue = (slug, facts) => ({ slug, writing: "", facts: { name: slug, type: "Pub", ...facts } });
  const out = figures([venue("a", { capacity: 50, closing_time: "03:30", entry_max: 12.5 }), venue("b", { capacity: 50, closing_time: "23:00", history: [{ title: "Undated" }, { date: "1741", title: "Opened" }] })]);
  assert.deepEqual(out.map((x) => x.n), out.map((x) => x.n).sort((a, b) => a - b));
  const find = (text) => out.find((x) => x.text.includes(text));
  assert.equal(find("smallest").who.length, 2); assert.equal(find("latest closing").shown, "3:30"); assert.equal(find("most you’d").shown, "£12.50"); assert.deepEqual([find("earliest").shown, find("earliest").note], ["1741", "Opened"]);
  assert.deepEqual(figures([]), []);
  for (const venues of [[], [venue("a")]]) assert.doesNotMatch(numbersBody({ venues, base: "/" }), /undefined|NaN|Infinity/);
});
test("the block of venues fills its rectangle, each by its size", () => {
  const boxes = pack([60, 30, 9, 1], 0, 0, 200, 100, (n) => n);
  for (const b of boxes) { assert.ok(Math.abs(b.w * b.h - b.i * 200) < 0.01); assert.ok(b.x >= -0.01 && b.y >= -0.01 && b.x + b.w <= 200.01 && b.y + b.h <= 100.01); }
  assert.equal(boxes.length, 4);
});

test("the list's filters pass, fail, or say they don't know", () => {
  const v = { find: "The Crown Old City Techno Pubs", types: ["Pub"], area: "Old City", music: ["Techno"], closes: "03:00", entry: 0, capacity: 150, step: false, scores: { light: 1, sound: 3 } }, is = (f) => passes(v, { ...nothing(), ...f });
  assert.equal(is({}), true); assert.equal(is({ q: "techno pubs" }), true); assert.equal(is({ q: "house" }), false);
  assert.equal(is({ feel: { light: "low" } }), true); assert.equal(is({ feel: { sound: "high" } }), false); assert.equal(is({ feel: { mood: "high" } }), null);
  assert.equal(is({ until: 3 }), true); assert.equal(is({ until: 4 }), false); assert.equal(is({ pay: "0" }), true); assert.equal(is({ least: "100", most: "150" }), true); assert.equal(is({ most: "149" }), false);
  assert.equal(is({ step: true }), false); assert.equal(is({ smoke: true }), null); assert.equal(is({ smoke: true, step: true }), false, "a no beats a don't know");
  assert.ok(hours("23:00") < hours("00:00") && hours("00:00") < hours("06:00")); assert.equal(hours("late"), null);
});
test("the list orders by a fact with unknowns last, and keeps A to Z for ties", () => {
  const v = (id, capacity) => ({ id, capacity, scores: {} }), ids = (sort) => inOrder([v("a"), v("b", 100), v("c", 300), v("d", 100)], sort).map((x) => x.id).join("");
  assert.equal(ids(""), "abcd"); assert.equal(ids("big"), "cbda"); assert.equal(ids("small"), "bdca"); assert.equal(ids("sound"), "abcd");
});
test("the list's address brings back the same filters, and nonsense in it is ignored", () => {
  const known = { types: ["Pub"], areas: ["St Jude's"], music: ["Drum & bass"], scales: ["light", "sound"] };
  const f = { ...nothing(), q: "a & b", type: "Pub", area: "St Jude's", music: "Drum & bass", feel: { light: "low" }, until: 4, pay: "0", most: "600", step: true, sort: "big" };
  assert.deepEqual(fromAddress(toAddress(f), known), f); assert.equal(toAddress(nothing()), "");
  assert.deepEqual(fromAddress("type=Nope&sort=toString&until=99&pay=-1&light=x&least=abc&step=1", known), nothing());
});
test("the venues page can't be broken by what is typed into a venue", () => {
  const v = { slug: "x", writing: "", facts: { name: "X", type: "Pub", summary: "</script><b>x" } }, html = venuesBody({ venues: [v], site: { sections: [] }, base: "/" });
  assert.doesNotMatch(html, /<b>x/); assert.match(JSON.parse(/id="venues-data">(.*)<\/script>/.exec(html)[1]).venues[0].find, /<\/script><b>x/);
});
test("the street drawing turns into places on the globe", () => {
  const drawn = shapes({ at: [-2.6, 51.5], scale: [1000, 1000], box: [-100, -100, 100, 100], names: ["High Street"], roads: [[0, 0, [0, 0, 10, 0]], [2, -1, [0, 0, 0, 10]]], rail: [], flows: [], places: [["Town", 100, 100]], green: [], water: [[[0, 0, 10, 0, 0, 10]]] });
  assert.deepEqual(drawn.roads.features.map((f) => f.properties.name), ["High Street", ""]);
  assert.deepEqual(drawn.places.features[0].geometry.coordinates.map((n) => n.toFixed(2)), ["-2.50", "51.40"]);
  const ring = drawn.water.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], ring.at(-1)); assert.equal(ring.length, 4);
});
