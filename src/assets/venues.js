// The list of venues: one line of filters, each opening a small menu, and the
// order they come in. The page carries the facts as data; this hides, sorts and
// says what is showing. The address keeps up, so a filtered list can be shared.
import { plain } from "./search.js";

const known = (x, test) => (x === undefined || x === null ? null : test(x));
/** "03:00" as hours after midnight. Late evening is below zero, so 23:00 closes before 01:00. */
export const hours = (t) => { const m = /^(\d\d):(\d\d)$/.exec(t ?? ""); return m ? (((Number(m[1]) + 12) % 24) - 12) + Number(m[2]) / 60 : null; };
export const nothing = () => ({ q: "", type: "", area: "", music: "", feel: {}, until: 0, pay: "", least: "", most: "", step: false, smoke: false, sort: "" });

/** Whether a venue passes: true, false, or null when a fact it turns on isn't known. */
export function passes(v, f) {
  const text = plain(v.find), all = [
    plain(f.q).split(" ").every((w) => text.includes(w)),
    !f.type || v.types.includes(f.type), !f.area || v.area === f.area, !f.music || v.music.includes(f.music),
    ...Object.entries(f.feel).map(([k, end]) => known(v.scores[k], (n) => (end === "low" ? n <= 2 : n >= 4))),
    !f.until || known(hours(v.closes), (h) => h >= f.until),
    f.pay === "" || known(v.entry, (n) => n <= Number(f.pay)),
    f.least === "" || known(v.capacity, (n) => n >= Number(f.least)), f.most === "" || known(v.capacity, (n) => n <= Number(f.most)),
    !f.step || known(v.step, Boolean), !f.smoke || known(v.smoke, Boolean),
  ];
  return all.includes(false) ? false : all.includes(null) ? null : true;
}
/** Orders to choose from: a name, what to go by, and 1 for low first or -1 for high first. */
export const ORDERS = {
  "": ["A to Z"], late: ["Closes latest", (v) => hours(v.closes), -1], cheap: ["Cheapest entry", (v) => v.entry, 1],
  big: ["Biggest", (v) => v.capacity, -1], small: ["Smallest", (v) => v.capacity, 1], sound: ["Best sound", (v) => v.scores.sound, -1],
  dark: ["Darkest", (v) => v.scores.light, 1], packed: ["Most packed", (v) => v.scores.space, -1], hidden: ["Most hidden", (v) => v.scores.discovery, 1],
};
/** The venues in order. They arrive A to Z, which settles ties, and an unknown goes last either way. */
export function inOrder(venues, sort) {
  const [, by, way] = ORDERS[sort];
  if (!by) return [...venues];
  return [...venues].sort((a, b) => { const x = by(a) ?? null, y = by(b) ?? null; return x === y ? 0 : x === null ? 1 : y === null ? -1 : (x - y) * way; });
}
const SINGLE = ["q", "type", "area", "music", "pay", "least", "most", "sort"];
/** The filters as an address, and back again. Anything that makes no sense in an address is ignored. */
export function toAddress(f) {
  const q = new URLSearchParams(SINGLE.filter((k) => f[k] !== "").map((k) => [k, f[k]]));
  for (const [k, end] of Object.entries(f.feel)) q.set(k, end);
  if (f.until) q.set("until", f.until);
  for (const k of ["step", "smoke"]) if (f[k]) q.set(k, "yes");
  return String(q);
}
export function fromAddress(text, { types, areas, music, scales }) {
  const q = new URLSearchParams(text), f = nothing(), one = (k, list) => { if (list.includes(q.get(k))) f[k] = q.get(k); };
  f.q = (q.get("q") ?? "").trim();
  one("type", types); one("area", areas); one("music", music); one("sort", Object.keys(ORDERS));
  for (const k of ["pay", "least", "most"]) if (/^\d{1,6}$/.test(q.get(k) ?? "")) f[k] = q.get(k);
  for (const k of scales) if (["low", "high"].includes(q.get(k))) f.feel[k] = q.get(k);
  if (/^[1-6]$/.test(q.get("until") ?? "")) f.until = Number(q.get("until"));
  for (const k of ["step", "smoke"]) f[k] = q.get(k) === "yes";
  return f;
}

const clock = (h) => `${String(h).padStart(2, "0")}:00`;
const html = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Runs the list. Calls changed() whenever what is showing changes. */
export function startVenues(root, changed) {
  const { venues, scales, groups } = JSON.parse(document.getElementById("venues-data").textContent);
  const $ = (id) => document.getElementById(id), list = root.querySelector(".names"), line = root.querySelector(".sift-line"), menu = root.querySelector(".sift-menu"), none = root.querySelector(".none"), says = $("venues-say");
  const rows = new Map(venues.map((v, i) => [v, list.children[i]]));
  const tally = (all) => [...all.filter(Boolean).reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())];
  const abc = (all) => tally(all).sort((a, b) => a[0].localeCompare(b[0], "en-GB"));
  const choices = { type: Object.keys(groups).map((t) => [t, venues.filter((v) => v.types.includes(t)).length]).filter(([, n]) => n), area: abc(venues.map((v) => v.area)), music: abc(venues.flatMap((v) => v.music)) };
  const label = (k, x) => (k === "type" ? groups[x] : x);
  const word = (s, end) => (s.key === "sound" ? "Great sound" : s[end]);
  let f = fromAddress(location.search, { types: choices.type.map(([x]) => x), areas: choices.area.map(([x]) => x), music: choices.music.map(([x]) => x), scales: scales.map((s) => s.key) }), open = "";

  // Past two, a count, so the line never grows long.
  const brief = (what, on) => (on.length > 2 ? `${what} (${on.length})` : on.join(", "));
  function drawLine() {
    const size = f.least && f.most ? `${f.least} to ${f.most}` : f.least ? `${f.least} or more` : f.most && `Up to ${f.most}`;
    const on = {
      type: f.type && label("type", f.type), area: f.area, music: f.music, feel: brief("Feel", scales.filter((s) => f.feel[s.key]).map((s) => word(s, f.feel[s.key]))),
      more: brief("More", [f.until && `${clock(f.until)} or later`, f.pay && (Number(f.pay) ? `£${f.pay} or less` : "Free"), size, f.step && "Step-free", f.smoke && "Smoking area"].filter(Boolean)),
    };
    const button = (k, text, cls = "") => `<button type="button" id="m-${k}" data-menu="${k}" aria-expanded="${open === k}" aria-controls="sift-menu"${cls && ` class="${cls}"`}>${html(text)}</button>`;
    line.innerHTML = Object.entries({ type: "Type", area: "Area", music: "Music", feel: "Feel", more: "More" }).map(([k, name]) => button(k, on[k] || name, on[k] ? "on" : "")).join("")
      + (f.q || Object.values(on).some(Boolean) ? '<button type="button" id="m-clear" class="clear" data-clear>Clear</button>' : "") + button("sort", ORDERS[f.sort][0], "order");
  }
  function drawMenu() {
    menu.hidden = !open;
    if (!open) return;
    if (open === "feel") {
      const set = (s, end, text) => `<button type="button" data-feel="${s.key}" data-end="${end}" aria-pressed="${(f.feel[s.key] ?? "") === end}"${end ? "" : ' class="any"'}>${text}</button>`;
      menu.innerHTML = `<div class="sets">${scales.map((s) => `<b id="feel-${s.key}">${s.label}</b><div role="group" aria-labelledby="feel-${s.key}">${set(s, "", "Any")}${s.key === "sound" ? set(s, "high", "Great") : set(s, "low", s.low) + set(s, "high", s.high)}</div>`).join("")}</div>`;
    } else if (open === "more") {
      const box = (id, name, step, attr) => `<input type="number" inputmode="numeric" min="0" step="${step}" id="${id}" placeholder="Any" value="${html(f[id])}" ${attr ?? `aria-label="${name}"`}>`;
      menu.innerHTML = `<div class="more-set"><label for="until">Open until</label><div class="until"><input type="range" min="0" max="6" step="1" value="${f.until}" id="until" style="--at:${f.until}"><output for="until"></output></div>
<label for="pay">Entry from</label><div>£${box("pay", "", 1, "")} or less</div>
<span>Capacity</span><div>${box("least", "Capacity, at least", 50)} to ${box("most", "Capacity, at most", 50)}</div>
<span>Must have</span><div><label><input type="checkbox" id="step"${f.step ? " checked" : ""}>Step-free entry</label><label><input type="checkbox" id="smoke"${f.smoke ? " checked" : ""}>Smoking area</label></div></div>`;
      sayUntil();
    } else {
      const all = open === "sort" ? Object.entries(ORDERS).map(([k, [name]]) => [k, name]) : [["", "Any", venues.length], ...choices[open].map(([x, n]) => [x, label(open, x), n])];
      menu.innerHTML = `<div class="opts" style="--rows:${all.length > 14 ? Math.ceil(all.length / 2) : all.length}">${all.map(([value, text, n]) => `<button type="button" data-value="${html(value)}" aria-pressed="${f[open] === value}">${html(text)}${n === undefined ? "" : `<span>${n}</span>`}</button>`).join("")}</div>`;
    }
    const box = menu.parentElement.getBoundingClientRect(), at = $(`m-${open}`).getBoundingClientRect(), edge = parseFloat(getComputedStyle(menu.parentElement).paddingLeft);
    menu.style.setProperty("--from", `${Math.max(edge, Math.min(at.left - box.left - 20, box.width - edge - menu.offsetWidth))}px`);
  }
  const sayUntil = () => { const slider = $("until"), text = f.until ? `${clock(f.until)} or later` : "Any time"; slider.style.setProperty("--at", f.until); slider.setAttribute("aria-valuetext", text); slider.nextElementSibling.textContent = text; };

  function drawList() {
    const results = new Map(venues.map((v) => [v, passes(v, f)])), shown = venues.filter((v) => results.get(v)), unsure = venues.filter((v) => results.get(v) === null).length;
    for (const [v, row] of rows) row.hidden = !results.get(v);
    list.append(...inOrder(venues, f.sort).map((v) => rows.get(v)));
    // The counts elsewhere go by main category, so say how many of these are mainly that.
    const mainly = f.type ? shown.filter((v) => v.types[0] === f.type).length : 0;
    says.textContent = [shown.length === venues.length ? `${shown.length} venues` : `${shown.length} of ${venues.length} venues`, f.q && ` for “${f.q}”`, mainly && mainly < shown.length && `, ${mainly} mainly ${groups[f.type].toLowerCase()}`, unsure && `. ${unsure} more might fit, but the facts aren’t known`].filter(Boolean).join("");
    none.hidden = shown.length > 0;
    const address = toAddress(f);
    history.replaceState(null, "", (address ? `?${address}` : location.pathname) + location.hash);
    changed();
  }
  /** After a change: if the top of the list has gone past, go back up to it. */
  function update() {
    drawLine(); drawList();
    const top = root.getBoundingClientRect().top;
    if (top < 0) scrollBy({ top, behavior: "instant" });
  }
  const shut = (focus) => { const from = open; open = ""; drawLine(); drawMenu(); if (focus && from) $(`m-${from}`).focus(); };
  const clear = () => { f = { ...nothing(), sort: f.sort }; open = ""; drawMenu(); update(); const box = document.querySelector(".find input"); if (box) box.value = ""; $("m-type").focus({ preventScroll: true }); };

  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-clear")) clear();
    else if (b.dataset.menu) { open = open === b.dataset.menu ? "" : b.dataset.menu; drawLine(); drawMenu(); $(b.id).focus({ preventScroll: true }); }
    else if (b.dataset.feel) {
      if (b.dataset.end) f.feel[b.dataset.feel] = b.dataset.end; else delete f.feel[b.dataset.feel];
      for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
      update();
    } else if (b.dataset.value !== undefined) { const from = open; f[from] = b.dataset.value; shut(); update(); $(`m-${from}`).focus({ preventScroll: true }); }
  });
  // These filter as they move. Their menu is left alone, or a drag would break off.
  menu.addEventListener("input", ({ target: el }) => {
    if (el.id === "until") { f.until = Number(el.value); sayUntil(); } else if (el.type === "checkbox") f[el.id] = el.checked;
    else f[el.id] = /^\d{1,6}$/.test(el.value) ? String(Number(el.value)) : "";
    update();
  });
  // Pressing anywhere else, tabbing out, or Escape puts the menu away.
  document.addEventListener("pointerdown", (e) => { if (open && !e.target.closest(".sift")) shut(); });
  root.querySelector(".sift").addEventListener("focusout", (e) => { if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) shut(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open) shut(true); });

  const box = document.querySelector(".find input");
  if (box && f.q) box.value = f.q;
  root.querySelector(".sift").hidden = false;
  drawLine(); drawList();
  return [...rows.values()];
}
