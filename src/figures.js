// The figures on the Numbers page. Worked out from the facts every time the
// site is built, so they keep up by themselves. To add one, copy a line below.
import { filled, shownScore, SCALES, typeName, typesOf } from "./schema.js";
import { metresBetween } from "./similar.js";

const plainName = (v) => v.facts.name.replace(/^the /i, "");
export const byName = (list) => [...list].sort((a, b) => plainName(a).localeCompare(plainName(b), "en-GB"));
/** Hours after midnight, so 03:30 is 3.5 and 23:00 is -1. NaN when it isn't a time. */
const hours = (t) => { const m = /^(\d\d):(\d\d)$/.exec(t ?? ""); return m ? ((Number(m[1]) + 12) % 24) - 12 + m[2] / 60 : NaN; };
const clock = (h) => `${Math.floor(h)}${h % 1 ? `:${String(Math.round((h % 1) * 60)).padStart(2, "0")}` : ""}`;
const thousands = (n) => n.toLocaleString("en-GB");
const about = (v) => (v.facts.capacity_approx ? "c.\u00a0" : "");

/** Every figure, smallest number first: { n, shown, unit, text, note, who (venues), blocks (count it out), list (names) }. */
export function figures(venues) {
  const out = [], score = (v, key) => { const s = SCALES.find((x) => x.key === key), n = v.facts.scales?.[key]; return filled(n) ? shownScore(s, n) : null; };
  const add = (x) => out.push({ shown: thousands(x.n), who: [], ...x });
  // How many venues something is true of
  const count = (one, many, test) => { const who = byName(venues.filter(test)); if (who.length) add({ n: who.length, text: who.length === 1 ? one : many, who, blocks: true }); };
  const kind = (type) => count(type.toLowerCase(), typeName(type).toLowerCase(), (v) => typesOf(v.facts).includes(type));
  // The most of something, or the least, and whose it is
  const record = (value, text, more = () => ({}), pick = Math.max) => {
    const known = venues.filter((v) => Number.isFinite(value(v))); if (!known.length) return;
    const n = pick(...known.map(value)), who = byName(known.filter((v) => value(v) === n)); add({ n, text, who, ...more(n, who[0]) });
  };
  const number = (key) => (v) => (filled(v.facts[key]) ? Number(v.facts[key]) : NaN), plays = (g) => (v) => v.facts.genres?.includes(g);

  const free = byName(venues.filter((v) => v.facts.entry_min === 0));
  if (free.length) add({ n: 0, shown: "£0", text: `is where entry starts at ${free.length} ${free.length === 1 ? "venue" : "venues"}`, who: free, blocks: true });
  kind("Boat"); kind("Warehouse"); kind("Basement");
  count("shuts after 4am", "shut after 4am", (v) => hours(v.facts.closing_time) > 4);
  count("has superb sound, a 5 out of 5", "have superb sound, a 5 out of 5", (v) => score(v, "sound") === 5);
  count("is as dark as they come, a 1 out of 5 for light", "are as dark as they come, a 1 out of 5 for light", (v) => score(v, "light") === 1);
  count("is in a Grade I or II listed building", "are in Grade I or II listed buildings", (v) => /^Grade/.test(v.facts.listed ?? ""));
  count("has a yard or a terrace", "have a yard or a terrace", (v) => v.facts.yard || v.facts.terrace);
  count("plays drum & bass", "play drum & bass", plays("Drum & bass"));
  count("plays house", "play house", plays("House"));
  count("venue on the site", "venues on the site", () => true);

  record(number("room_count"), "rooms, more than anywhere else");
  record((v) => { const h = hours(v.facts.closing_time); return h > 0 ? h : NaN; }, "is the latest closing time", (n) => ({ shown: clock(n), unit: "am" }));
  record((v) => v.facts.genres?.length || NaN, "kinds of music in one place");
  record(number("capacity"), "people fill the smallest venue", (n, v) => ({ shown: about(v) + thousands(n) }), Math.min);
  record(number("capacity"), "people fit in the biggest venue", (n, v) => ({ shown: about(v) + thousands(n) }));
  record(number("entry_max"), "is the most you’d usually pay on the door", (n) => ({ shown: `£${Number.isInteger(n) ? n : n.toFixed(2)}` }));
  const dates = (v) => (v.facts.history ?? []).filter((h) => /^\d{4}/.test(h.date ?? "")), year = (h) => Number(h.date.slice(0, 4));
  record((v) => Math.min(...dates(v).map(year)), "is the earliest date in the guide", (n, v) => ({ shown: String(n), note: dates(v).find((h) => year(h) === n).title }), Math.min);

  const areas = [...new Set(venues.map((v) => v.facts.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en-GB"));
  if (areas.length > 1) add({ n: areas.length, text: "parts of the city", list: areas });
  const placed = venues.filter((v) => filled(v.facts.lat) && filled(v.facts.lng));
  const pairs = placed.flatMap((a, i) => placed.slice(i + 1).map((b) => ({ m: metresBetween(a, b), who: byName([a, b]) }))).sort((a, b) => a.m - b.m);
  if (pairs.length > 1) {
    // Map pins can be a building or so out, so these are rounded.
    const near = pairs[0], far = pairs.at(-1), size = (m) => (m < 1000 ? { n: Math.round(m / 10) * 10, unit: "m" } : { n: Math.round(m / 100) / 10, unit: "km" });
    add({ ...size(near.m), text: "between the two closest venues", who: near.who }); add({ ...size(far.m), text: "between the two furthest apart", who: far.who });
  }
  return out.sort((a, b) => a.n - b.n || Boolean(b.blocks) - Boolean(a.blocks));
}
