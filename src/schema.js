// Every fact a venue can have. To add one, add a line here: the page, the
// editor and the importer all read this list.

// Categories, each with the name of its colour in style.css. A venue has one main
// one (`type`), which sets its colour, and any number of others (`other_types`).
export const TYPES = {
  // What a place mainly is
  "Nightclub": "club",
  "Late bar": "bar",
  "Pub": "pub",
  "Gig venue": "gig",
  "Arts space": "arts",
  "Event space": "event",
  // What it is in
  "Warehouse": "place",
  "Basement": "place",
  "Boat": "place",
  "Outdoor": "place",
};
/** A category as a label: plural for a group or a count, "6 Pubs", and as it is for one venue. */
export const typeName = (type, n = 2) => (n === 1 || type === "Outdoor" ? type : `${type}s`);
// Names used before, and still used by the Scene app.
const RENAMED = { "Club": "Nightclub", "Bar": "Late bar", "Pub or back room": "Pub", "One-off": "Event space" };
const typeNow = (t) => RENAMED[t] ?? t;
/** Every category a venue is in, main one first. */
export const typesOf = (facts) => [...new Set([facts.type, ...(facts.other_types ?? [])])];
/** The same facts with old category names swapped for today's, and repeats and unknown extras dropped. */
export function withTypesNow({ other_types, ...facts }) {
  const type = typeNow(facts.type), others = typesOf({ type, other_types: (other_types ?? []).map(typeNow) }).slice(1).filter((t) => t in TYPES);
  return { ...facts, type, ...(others.length ? { other_types: others } : {}) };
}
export const STATUSES = ["Open", "Occasional", "Temporarily closed", "Under threat", "Closed", "Demolished"];
export const GONE = ["Closed", "Demolished"];

const GENRES = ["House", "Techno", "Drum & bass", "Jungle", "Dubstep", "Garage", "Bassline", "Disco", "Electro", "Breaks", "Ambient", "Dub & reggae", "Hip-hop", "Grime", "Trance", "Hardcore", "Tekno", "Experimental", "Afrobeats & amapiano", "Pop", "Indie", "Rock", "Metal", "Live bands"];

// type: text, number, yesno, choice (one of options, or anything typed), list (separated by commas)
const f = (key, label, type = "text", more = {}) => ({ key, label, type, ...more });

export const FACT_GROUPS = [
  { title: "Where", fields: [
    f("address", "Address"), f("area", "Area"), f("city", "City"), f("website", "Website", "text", { link: true }),
    f("whats_on", "What’s on (link to the venue’s Headfirst page, or another listings page)", "text", { hidden: true }),
    f("lat", "Latitude", "number", { hidden: true }), f("lng", "Longitude", "number", { hidden: true }),
  ] },
  { title: "The place", fields: [
    f("status", "Status", "choice", { options: STATUSES, strict: true }),
    f("capacity", "Capacity", "number"), f("capacity_approx", "Capacity is approximate (shown as “c.”)", "yesno", { hidden: true }), f("room_count", "Rooms", "number"), f("floor_count", "Floors", "number"),
    f("genres", "Music", "list", { options: GENRES }),
    f("former_names", "Formerly", "list"), f("nicknames", "Also known as", "list"),
    f("tags", "Tags", "list", { options: ["sweatbox", "maze", "industrial", "DIY", "sunrise-friendly", "vinyl-minded", "queer-led", "community-run", "low ceiling", "hidden entrance"] }),
  ] },
  { title: "Building", fields: [
    f("original_use", "Built as"), f("era", "Era", "choice", { options: ["Pre-1800", "Georgian", "Victorian", "Edwardian", "Interwar", "Post-war", "1970s–1990s", "2000s onwards"] }),
    f("material", "Material", "list", { options: ["Brick", "Stone", "Concrete", "Steel", "Timber", "Corrugated metal", "Glass", "Canvas"] }),
    f("listed", "Listed", "choice", { options: ["Not listed", "Grade II", "Grade II*", "Grade I", "Locally listed"] }),
  ] },
  { title: "Hours and prices", fields: [
    f("closing_time", "Usually closes"), f("licensed_until", "Licensed until"), f("last_entry", "Last entry"),
    f("entry_min", "Entry from", "number", { money: true }), f("entry_max", "Entry up to", "number", { money: true }),
    f("drink_price", "Drinks", "choice", { options: ["Cheap", "Fair", "Pricey", "Eye-watering"] }),
    f("cloakroom", "Cloakroom", "choice", { options: ["No", "Free", "Paid"] }),
    f("payment", "Card or cash", "choice", { options: ["Card only", "Cash only", "Both"] }),
  ] },
  { title: "Door", fields: [
    f("search_level", "Search", "choice", { options: ["None", "Light", "Thorough", "Airport"] }),
    f("id_scan", "ID scan", "yesno"), f("re_entry", "Re-entry", "yesno"), f("dress_code", "Dress code"),
    f("phone_policy", "Phones", "choice", { options: ["No rule", "Discouraged", "Cameras covered", "Phones locked away"] }),
  ] },
  { title: "Outside", fields: [
    f("smoking_area", "Smoking area", "yesno"), f("terrace", "Terrace", "yesno"), f("yard", "Yard", "yesno"),
    f("outdoor_cover", "Cover", "choice", { options: ["None", "Partial", "Full"] }), f("outdoor_music", "Music outside", "yesno"),
  ] },
  { title: "Access and welfare", fields: [
    f("step_free", "Step-free entry", "yesno"), f("accessible_toilets", "Accessible toilets", "yesno"), f("lift", "Lift", "yesno"),
    f("seating", "Seating", "yesno"), f("quiet_area", "Quiet area", "yesno"),
    f("welfare_staff", "Welfare staff", "yesno"), f("medics", "Medics", "yesno"), f("strobe_warnings", "Strobe warnings", "yesno"),
  ] },
  { title: "Getting home", fields: [
    f("night_bus", "Night bus"), f("taxi", "Taxis"),
    f("walkability", "On foot", "choice", { options: ["Easy walk", "Long walk", "Needs transport"] }), f("late_food", "Late food"),
  ] },
];
export const FIELDS = FACT_GROUPS.flatMap((g) => g.fields);

// Scores run from 1 (low) to 5 (high). `flip` marks one stored the other way
// round, as the Scene app does (1 is packed): always read it through shownScore.
export const SCALES = [
  { key: "light", label: "Light", low: "Dark", high: "Bright" },
  { key: "space", label: "Space", low: "Roomy", high: "Packed", flip: true },
  { key: "finish", label: "Finish", low: "Raw", high: "Polished" },
  { key: "sound", label: "Sound", low: "Poor", high: "Superb" },
  { key: "mood", label: "Mood", low: "Laid-back", high: "Party" },
  { key: "discovery", label: "Discovery", low: "Hidden", high: "Famous", flip: true },
];
/** Turns a stored score into the one shown, and a shown one back into the stored one. */
export const shownScore = (scale, n) => (scale.flip ? 6 - Number(n) : Number(n));

// Lists with several boxes per line.
export const TABLES = {
  rooms: { title: "Rooms", add: "Add a room", cols: [f("name", "Room"), f("capacity", "Capacity", "number"), f("capacity_approx", "Approximate?", "yesno"), f("ceiling_height", "Ceiling, m", "number"), f("floor", "Floor"), f("sound", "Sound system")] },
  history: { title: "History", add: "Add a date", cols: [f("date", "When"), f("title", "What happened")] },
  sources: { title: "Sources", add: "Add a source", cols: [f("title", "Name"), f("url", "Link")] },
};

export const filled = (v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

export const slugify = (name) => name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
