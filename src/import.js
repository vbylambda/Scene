// Turns a file from the Scene desktop app into venues for this site. Reads the
// app's own export ("scene-catalogue") and its import files ("scene-import").
// Facts land in the fact boxes. Anything written, or without a box here, goes
// into the venue's notes, which the site never shows.
import { FIELDS, SCALES, TYPES, filled, slugify, withTypesNow } from "./schema.js";

const FACT_KEYS = new Set(["other_types", ...FIELDS.map((f) => f.key)]);
const SCALE_KEYS = new Set(SCALES.map((s) => `scale_${s.key}`));
const say = (v) => (v === true ? "yes" : v === false ? "no" : Array.isArray(v) ? v.join(", ") : String(v));
const label = (key) => key.replace(/^scale_/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => filled(v)));
const byDate = (a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999");
const systemText = (s) => [s.maker, s.type].filter(Boolean).join(" ") || s.name;

/** One venue from { name, type, values: {key: {value, confidence, url, title}}, rooms, history, tags, notes, lat, lng } */
function venue(s, checked) {
  const facts = clean({ name: s.name, type: withTypesNow({ type: s.type }).type in TYPES ? s.type : "Event space", tags: s.tags, lat: s.lat, lng: s.lng, checked });
  const notes = s.notes ? [s.notes.trim()] : [], extra = [], scales = {}, genres = new Set(), sources = new Map();
  const cite = (x) => { if (x?.url && /^https?:/.test(x.url)) sources.set(x.url, { title: x.title || new URL(x.url).hostname, url: x.url }); };
  const doubt = (v) => (v.confidence === "rumour" ? " (unconfirmed)" : "");
  for (const [key, v] of Object.entries(s.values)) {
    if (!filled(v.value)) continue;
    cite(v);
    if (v.confidence !== "rumour" && FACT_KEYS.has(key)) { facts[key] = v.value; if (key === "capacity" && v.confidence !== "confirmed") facts.capacity_approx = true; }
    else if (v.confidence !== "rumour" && SCALE_KEYS.has(key)) scales[key.slice(6)] = v.value;
    else extra.push(`- ${v.label ?? label(key)}: ${say(v.value)}${doubt(v)}`);
  }
  const rooms = [];
  for (const r of s.rooms) {
    const room = { name: r.name }, more = [];
    for (const [key, v] of Object.entries(r.values)) {
      if (!filled(v.value)) continue;
      cite(v);
      if (key === "genres_hosted" && v.confidence !== "rumour") v.value.forEach((g) => genres.add(g));
      else if (["capacity", "ceiling_height", "floor"].includes(key) && v.confidence !== "rumour") { room[key] = Array.isArray(v.value) ? v.value.join(", ") : v.value; if (key === "capacity" && v.confidence !== "confirmed") room.capacity_approx = true; }
      else more.push(`- ${v.label ?? label(key)}: ${say(v.value)}${doubt(v)}`);
    }
    room.sound = r.systems.map(systemText).join("; ");
    // A nameless room with nothing measured only stood for the venue itself.
    if (Object.entries(room).some(([k, v]) => k !== "name" && filled(v)) || r.name) rooms.push(clean({ ...room, name: r.name || "Main room" }));
    if (r.notes || more.length) extra.push("", `### ${r.name || "Main room"}`, "", ...(r.notes ? [r.notes.trim(), ""] : []), ...more);
  }
  if (genres.size) facts.genres = [...genres];
  if (Object.keys(scales).length) facts.scales = scales;
  if (rooms.length) facts.rooms = rooms;
  s.history.forEach((h) => cite(h.from));
  const history = s.history.map((h) => clean({ date: h.date, title: h.title || label(h.kind) })).sort(byDate);
  if (history.length) facts.history = history;
  s.history.filter((h) => h.note).forEach((h) => extra.push(`- ${h.date ?? "Undated"}, ${h.title || h.kind}: ${h.note}`));
  if (sources.size) facts.sources = [...sources.values()];
  if (extra.length) notes.push(extra.join("\n").trim());
  return { slug: slugify(s.name), facts: withTypesNow(facts), notes: notes.length ? `${notes.join("\n\n")}\n` : "" };
}

function fromImport(d) {
  const src = (v) => ({ ...v, url: d.sources?.[v.source]?.url, title: d.sources?.[v.source]?.title });
  const values = (o = {}) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, src(v)]));
  return d.spaces.map((s) => venue({
    ...s, values: values(s.values), history: (s.history ?? []).map((h) => ({ ...h, from: d.sources?.[h.source] })),
    rooms: (s.rooms ?? []).map((r) => ({ ...r, values: values(r.values), systems: r.systems ?? [] })),
  }, d.checked));
}

function fromCatalogue(d) {
  const t = (name) => d.tables[name] ?? [];
  const index = (name) => new Map(t(name).map((r) => [r.id, r]));
  const meta = index("value_meta"), sources = index("sources"), systems = index("sound_systems"), tags = index("tags"), custom = index("custom_fields");
  const skip = new Set(["id", "name", "main_type", "lat", "lng", "notes", "created_at", "updated_at", "space_id", "position"]);
  const evidence = (m) => ({ confidence: m?.confidence, url: sources.get(m?.source_id)?.url, title: sources.get(m?.source_id)?.title });
  const values = (row, entity) => ({
    ...Object.fromEntries(Object.entries(row).filter(([k]) => !skip.has(k) && !k.startsWith("rating"))
      .map(([k, value]) => [k, { value, ...evidence(meta.get(`${row.id}:${entity}.${k}`)) }])),
    ...Object.fromEntries(t("custom_values").filter((c) => c.entity_id === row.id && custom.has(c.field_id))
      .map((c) => [`custom.${c.field_id}`, { value: c.value, label: custom.get(c.field_id).label, ...evidence(meta.get(`${row.id}:custom.${c.field_id}`)) }])),
  });
  const tagsOf = (id) => t("entity_tags").filter((e) => e.entity_id === id).map((e) => tags.get(e.tag_id)?.name).filter(Boolean);
  return t("spaces").map((s) => {
    const rooms = t("rooms").filter((r) => r.space_id === s.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    return venue({
      name: s.name, type: s.main_type, lat: s.lat, lng: s.lng, notes: s.notes,
      tags: [...new Set([s.id, ...rooms.map((r) => r.id)].flatMap(tagsOf))],
      values: values(s, "space"),
      history: t("history").filter((h) => h.space_id === s.id).map((h) => ({ ...h, from: sources.get(h.source_id) })),
      rooms: rooms.map((r) => ({ name: r.name, notes: r.notes, values: values(r, "room"),
        systems: t("room_systems").filter((l) => l.room_id === r.id && !l.to_date).map((l) => systems.get(l.system_id)).filter(Boolean) })),
    });
  });
}

/** Reads the text of a file. Throws a plain sentence when it cannot be used. */
export function readSceneFile(text) {
  let d;
  try { d = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error("That file isn’t readable JSON. In Scene, use Settings, Backup, then the JSON button."); }
  if (d?.format === "scene-catalogue" && d.tables) return fromCatalogue(d);
  if (d?.format === "scene-import" && Array.isArray(d.spaces)) return fromImport(d);
  throw new Error("That isn’t a Scene export. In Scene, use Settings, Backup, then the JSON button.");
}

const isStub = (facts) => Object.keys(facts).every((k) => ["name", "type", "updated"].includes(k));

/** Adds an imported venue to what the site already has. Only blanks are filled; nothing already there changes. */
export function mergeVenue(have, incoming) {
  if (!have) return incoming;
  const base = isStub(have.facts) ? { ...have.facts, type: incoming.facts.type } : have.facts;
  const facts = { ...base };
  for (const [k, v] of Object.entries(incoming.facts)) {
    if (k === "scales") facts.scales = { ...v, ...base.scales };
    else if (k === "capacity_approx" && filled(base.capacity)) continue; // the figure already here keeps its own wording
    else if (!filled(facts[k])) facts[k] = v;
  }
  return { ...have, facts, notes: have.notes?.trim() ? have.notes : incoming.notes };
}
