// Which venues to suggest at the bottom of each venue's page. Worked out from
// the facts every time the site is built, so nothing here needs keeping up.
import { GONE, SCALES, filled, shownScore } from "./schema.js";

const average = (list) => list.reduce((n, x) => n + x, 0) / list.length;
const going = (v, venues) => venues.filter((o) => o.slug !== v.slug && !GONE.includes(o.facts.status));
const score = (o, s) => shownScore(s, o.facts.scales[s.key]);

/** How alike two venues' scores are, 0 to 1. Unknown (null) with fewer than four scores in common. */
function alikeInScores(a, b) {
  const both = SCALES.filter((s) => filled(a.facts.scales?.[s.key]) && filled(b.facts.scales?.[s.key]));
  return both.length < 4 ? null : 1 - average(both.map((s) => Math.abs(score(a, s) - score(b, s)))) / 4;
}
/** How alike two venues' music is, 0 to 1. A kind few venues play says more than one that is everywhere. */
function alikeInMusic(a, b, weight) {
  const x = a.facts.genres ?? [], y = b.facts.genres ?? [], sum = (l) => l.reduce((n, g) => n + weight(g), 0);
  return x.length && y.length ? sum(x.filter((g) => y.includes(g))) / sum([...new Set([...x, ...y])]) : null;
}

// What two venues share, in words: only where both are at the same end of a scale.
const WORDS = { sound: (w) => `${w} sound`, mood: (w) => `${w} mood` };
function inCommon(a, b, weight) {
  const feel = SCALES.flatMap((s) => {
    if (!filled(a.facts.scales?.[s.key]) || !filled(b.facts.scales?.[s.key])) return [];
    const [x, y] = [score(a, s), score(b, s)], word = x <= 2 && y <= 2 ? s.low : x >= 4 && y >= 4 ? s.high : "";
    return word ? [WORDS[s.key]?.(word) ?? word] : [];
  });
  const music = (a.facts.genres ?? []).filter((g) => b.facts.genres?.includes(g)).sort((g, h) => weight(h) - weight(g)).slice(0, 3);
  return [...feel, ...music];
}

/** The venues most like this one, counting scores and music equally: [{ venue, shared }]. */
export function similarTo(v, venues, count = 4) {
  const all = [v, ...going(v, venues)], playing = (g) => all.filter((o) => o.facts.genres?.includes(g)).length;
  const weight = (g) => Math.log(1 + all.length / playing(g));
  const pairs = all.slice(1).map((venue) => ({ venue, scores: alikeInScores(v, venue), music: alikeInMusic(v, venue, weight) }));
  // An unknown half counts as average, so it neither helps nor hurts a venue.
  const known = (key) => pairs.map((p) => p[key]).filter((x) => x !== null), middle = { scores: known("scores"), music: known("music") };
  const half = (p, key) => p[key] ?? (middle[key].length ? average(middle[key]) : 0);
  return pairs.filter((p) => p.scores !== null || p.music)
    .map((p) => ({ venue: p.venue, alike: half(p, "scores") + half(p, "music"), shared: inCommon(v, p.venue, weight) }))
    .filter((p) => p.shared.length)
    .sort((a, b) => b.alike - a.alike || a.venue.facts.name.localeCompare(b.venue.facts.name, "en-GB")).slice(0, count);
}

const placed = (v) => filled(v.facts.lat) && filled(v.facts.lng);
/** Metres between two venues in a straight line. */
export function metresBetween(a, b) {
  const rad = Math.PI / 180, x = (b.facts.lng - a.facts.lng) * rad * Math.cos(((a.facts.lat + b.facts.lat) / 2) * rad), y = (b.facts.lat - a.facts.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}
/** The closest venues: [{ venue, metres }]. */
export function nearestTo(v, venues, count = 4) {
  if (!placed(v)) return [];
  return going(v, venues).filter(placed).map((venue) => ({ venue, metres: metresBetween(v, venue) })).sort((a, b) => a.metres - b.metres).slice(0, count);
}
/** Map pins can be a building or so out, so distances are only ever rough. */
export const distanceText = (m) => (m < 75 ? "Less than 100 m away" : m < 975 ? `About ${Math.round(m / 50) * 50} m away` : `About ${(m / 1000).toFixed(1)} km away`);
