// The map under the list of venues. The streets are a drawing kept with the
// site (map.json, made by tools/make-map.py), so nothing is asked of anyone else.
// It shows whichever venues the list is showing.
const INK = "#141414", FONT = "Archivo, 'Helvetica Neue', Arial, sans-serif";
const MIN = 0.03, MAX = 2.2; // pixels per map unit; a unit is half a metre
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/** Turns the file's steps from point to point back into points. */
export function points(steps) {
  const out = [];
  for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) out.push([x += steps[i], y += steps[i + 1]]);
  return out;
}
/** Venues too close together to tell apart on screen, gathered into groups. */
export function gather(spots, gap) {
  const groups = [];
  for (const s of spots) {
    const g = groups.find((o) => Math.hypot(o.x - s.x, o.y - s.y) < gap);
    if (!g) { groups.push({ x: s.x, y: s.y, all: [s] }); continue; }
    g.all.push(s);
    g.x = g.all.reduce((n, o) => n + o.x, 0) / g.all.length; g.y = g.all.reduce((n, o) => n + o.y, 0) / g.all.length;
  }
  return groups;
}
/** The middle of town: leaves out anything far from the rest, so one distant venue doesn't shrink everything. */
export function core(venues) {
  const mid = (key) => venues.map((v) => v[key]).sort((a, b) => a - b)[venues.length >> 1];
  const x = mid("x"), y = mid("y"), far = venues.map((v) => Math.hypot(v.x - x, v.y - y)), usual = [...far].sort((a, b) => a - b)[Math.floor(venues.length * 0.75)];
  return venues.filter((_, i) => far[i] <= Math.max(usual * 2.5, 2000));
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export async function startMap(section, rows) {
  const { base } = document.body.dataset, box = section.querySelector(".map"), say = section.querySelector("[data-map-says]");
  const response = await fetch(`${base}assets/map.json`);
  if (!response.ok) throw new Error(`map.json: ${response.status}`);
  const data = await response.json();
  const place = (lng, lat) => ({ x: (lng - data.at[0]) * data.scale[0], y: (data.at[1] - lat) * data.scale[1] });
  const venues = rows.filter((r) => r.dataset.at).map((row) => {
    const [lat, lng] = row.dataset.at.split(",").map(Number), pick = (s) => row.querySelector(s)?.textContent.trim() ?? "";
    return { row, lat, lng, ...place(lng, lat), name: row.dataset.name, href: row.querySelector("a").href, summary: pick(".row-sum"), note: [pick(".row-type"), pick(".row-area")].filter(Boolean).join(" · "), paper: [...row.classList].find((c) => c.startsWith("stock-")) };
  });

  const path = (list, closed) => {
    const p = new Path2D();
    for (const steps of list) { points(steps).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); if (closed) p.closePath(); }
    return p;
  };
  const water = path(data.water.flat(), true), green = path(data.green.flat(), true), rail = path(data.rail);
  const roads = [0, 1, 2, 3].map((l) => path(data.roads.filter((r) => r[0] === l).map((r) => r[2])));
  const streets = data.roads.filter((r) => r[1] >= 0).map(([level, n, steps]) => {
    const pts = points(steps), at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { level, name: data.names[n], pts, at, long: at.at(-1) };
  }).sort((a, b) => a.level - b.level || b.long - a.long);

  const canvas = el("canvas"), pins = el("div", "pins"), hint = el("p", "map-hint"), tools = el("div", "map-tools");
  canvas.setAttribute("aria-hidden", "true"); hint.hidden = true;
  const button = (label, text, go) => { const b = el("button", "", text); b.type = "button"; b.setAttribute("aria-label", label); b.title = label; b.addEventListener("click", go); tools.append(b); };
  button("Zoom in", "+", () => zoom(1.8)); button("Zoom out", "−", () => zoom(1 / 1.8));
  box.replaceChildren(canvas, pins, tools, hint);
  const pen = canvas.getContext("2d"), dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
  let view = { x: 0, y: 0, k: 0.1 }, wide = 0, high = 0, open = null, colour, waiting = false, moving = 0;

  const readColours = () => { const s = getComputedStyle(section), c = (n) => s.getPropertyValue(n).trim(); colour = { land: c("--map-land"), water: c("--map-water"), green: c("--map-green"), road: c("--map-road"), edge: c("--map-edge"), text: c("--map-text"), rail: c("--map-rail") }; };
  const seen = () => venues.filter((v) => !v.row.hidden);
  const screen = (x, y) => [(x - view.x) * view.k + wide / 2, (y - view.y) * view.k + high / 2];
  const later = () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; draw(); }); } };

  function set(next) {
    const [x0, y0, x1, y1] = data.box;
    view = { k: clamp(next.k, MIN, MAX), x: clamp(next.x, x0, x1), y: clamp(next.y, y0, y1) };
    later();
  }
  /** Glides to a view, or jumps if less motion has been asked for. */
  function go(next) {
    const from = { ...view }, start = performance.now(), run = ++moving;
    next = { ...next, k: clamp(next.k, MIN, MAX) };
    if (still.matches || document.hidden) return set(next);
    const step = (now) => {
      if (run !== moving) return;
      const t = clamp((now - start) / 320, 0, 1), e = 1 - (1 - t) ** 3, k = from.k * (next.k / from.k) ** e;
      // Move in step with the zoom, so the target drifts straight to the middle.
      const part = Math.abs(next.k - from.k) < 1e-6 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / next.k);
      set({ k, x: from.x + (next.x - from.x) * part, y: from.y + (next.y - from.y) * part });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function zoom(by, px = wide / 2, py = high / 2, glide = true) {
    const k = clamp(view.k * by, MIN, MAX), x = view.x + (px - wide / 2) * (1 / view.k - 1 / k), y = view.y + (py - high / 2) * (1 / view.k - 1 / k);
    if (glide) go({ x, y, k }); else { moving++; set({ x, y, k }); }
  }
  function fit(list, glide = true) {
    if (!list.length || !wide) return;
    const xs = list.map((v) => v.x), ys = list.map((v) => v.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const side = Math.min(90, wide * 0.14), next = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min((wide - side * 2) / Math.max(x1 - x0, 1), (high - 110) / Math.max(y1 - y0, 1), 0.8) };
    if (glide) go(next); else { moving++; set(next); }
  }

  /* The streets */
  function drawStreets() {
    const dpr = Math.min(devicePixelRatio || 1, 2), k = view.k, W = Math.round(wide * dpr), H = Math.round(high * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = colour.land; pen.fillRect(0, 0, W, H);
    pen.setTransform(k * dpr, 0, 0, k * dpr, (wide / 2 - view.x * k) * dpr, (high / 2 - view.y * k) * dpr);
    pen.lineJoin = "round"; pen.lineCap = "round";
    pen.fillStyle = colour.green; pen.fill(green, "evenodd");
    pen.fillStyle = colour.water; pen.fill(water, "evenodd");
    // Widths in map units, but never thinner than a hairline on screen.
    const px = (metres, least) => Math.max(metres * 2, least / k);
    const sizes = [[14, 2.6], [10, 1.7], [6, 0.8], [2.5, 0.8]], shown = [0, 0, 0.09, 0.45];
    if (k > 0.05) { pen.strokeStyle = colour.rail; pen.lineWidth = px(0.8, 0.8); pen.stroke(rail); }
    for (const l of [3, 2, 1, 0]) if (k > shown[l] && k > 0.3 && l < 3) { pen.strokeStyle = colour.edge; pen.lineWidth = px(...sizes[l]) + 2 / k; pen.stroke(roads[l]); }
    for (const l of [3, 2, 1, 0]) if (k > shown[l]) { pen.strokeStyle = colour.road; pen.lineWidth = px(...sizes[l]); pen.stroke(roads[l]); }
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function nameStreets(taken) {
    const k = view.k, from = [0.1, 0.2, 0.5, 0.9], used = new Map();
    pen.textAlign = "center"; pen.textBaseline = "middle"; pen.lineJoin = "round";
    for (const s of streets) {
      if (k < from[s.level] || s.long * k < 50) continue;
      const half = s.long / 2, i = Math.max(1, s.at.findIndex((d) => d >= half)), [a, b] = [s.pts[i - 1], s.pts[i]], part = (half - s.at[i - 1]) / (s.at[i] - s.at[i - 1] || 1);
      const [x, y] = screen(a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part);
      if (x < 0 || y < 0 || x > wide || y > high) continue;
      pen.font = `${s.level < 2 ? 600 : 450} ${s.level < 2 ? 12 : 11}px ${FONT}`;
      const w = pen.measureText(s.name).width;
      if (w > s.long * k) continue;
      let turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (turn > Math.PI / 2) turn -= Math.PI; else if (turn < -Math.PI / 2) turn += Math.PI;
      const bw = Math.abs(Math.cos(turn)) * w + 14, bh = Math.abs(Math.sin(turn)) * w + 14, r = [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2];
      if (hits(r, taken) || (used.get(s.name) ?? []).some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 320)) continue;
      taken.push(r); used.set(s.name, [...(used.get(s.name) ?? []), [x, y]]);
      pen.save(); pen.translate(x, y); pen.rotate(turn);
      pen.strokeStyle = colour.road; pen.lineWidth = 3.5; pen.strokeText(s.name, 0, 0); pen.fillStyle = colour.text; pen.fillText(s.name, 0, 0);
      pen.restore();
    }
  }
  const hits = ([a, b, c, d], list) => list.some(([e, f, g, h]) => a < g && c > e && b < h && d > f);

  /* The venues */
  const pinFor = new Map(), widths = new Map();
  const nameWidth = (name) => { if (!widths.has(name)) { pen.font = `750 15px ${FONT}`; widths.set(name, pen.measureText(name).width * 0.9 + 16); } return widths.get(name); };
  function drawPins(taken) {
    const spots = seen().map((v) => { const [x, y] = screen(v.x, v.y); return { v, x, y }; }).filter((s) => s.x >= 0 && s.y >= 0 && s.x <= wide && s.y <= high);
    // Fully zoomed in, everything stands alone.
    const groups = gather(spots, view.k >= MAX * 0.98 ? 0 : 25), keep = new Set();
    for (const g of groups) taken.push([g.x - 12, g.y - 12, g.x + 12, g.y + 12]);
    taken.push([wide - 62, 0, wide, 116]);
    for (const g of groups.sort((a, b) => (b.all.some((s) => s.v === open) - a.all.some((s) => s.v === open)) || a.y - b.y)) {
      const key = g.all.map((s) => s.v.href).join(" "), one = g.all.length === 1 ? g.all[0].v : null;
      let pin = pinFor.get(key);
      if (!pin) {
        pin = el("button", one ? `pin ${one.paper}` : "pin many"); pin.type = "button";
        pin.append(el("i", "", one ? "" : String(g.all.length)), el("span", "", one ? one.name : ""));
        pin.setAttribute("aria-label", one ? one.name : `${g.all.length} venues close together: ${g.all.map((s) => s.v.name).join(", ")}. Zoom in.`);
        if (!one) pin.title = g.all.map((s) => s.v.name).join(", ");
        pin.addEventListener("click", () => { if (one) show(one); else apart(g.all.map((s) => s.v)); });
        pinFor.set(key, pin);
      }
      keep.add(pin);
      if (!pin.isConnected) pins.append(pin);
      pin.style.transform = `translate(${Math.round(g.x)}px, ${Math.round(g.y)}px)`;
      if (!one) continue;
      pin.classList.toggle("on", one === open);
      const w = nameWidth(one.name), sides = { right: [g.x + 12, g.y - 13, g.x + 12 + w, g.y + 13], left: [g.x - 12 - w, g.y - 13, g.x - 12, g.y + 13], below: [g.x - w / 2, g.y + 12, g.x + w / 2, g.y + 38], above: [g.x - w / 2, g.y - 38, g.x + w / 2, g.y - 12] };
      const side = Object.keys(sides).find((s) => { const r = sides[s]; return r[0] > 2 && r[2] < wide - 2 && r[1] > 2 && r[3] < high - 2 && !hits(r, taken); });
      if (side) taken.push(sides[side]);
      pin.dataset.side = side ?? (g.x > wide / 2 ? "left" : "right"); pin.classList.toggle("quiet", !side);
    }
    for (const [key, pin] of pinFor) if (!keep.has(pin)) { if (pin === document.activeElement) box.focus({ preventScroll: true }); pin.remove(); pinFor.delete(key); }
  }
  /** Zooms until a group comes apart. */
  function apart(list) {
    const xs = list.map((v) => v.x), ys = list.map((v) => v.y), spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
    go({ x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.max(view.k * 1.8, Math.min((Math.min(wide, high) * 0.5) / spread, MAX)) });
  }

  let card = null;
  function show(v) {
    card?.remove(); card = null; open = v;
    if (v) {
      card = el("div", `map-card stock ${v.paper}`); card.setAttribute("role", "group"); card.setAttribute("aria-label", v.name);
      const name = el("a", "map-name", v.name), way = el("a", "", "Directions"), acts = el("p", "map-acts"), shut = el("button", "", "×"), page = el("a", "", "Open the page");
      name.href = page.href = v.href; way.href = `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}`; way.rel = "noopener"; way.target = "_blank";
      shut.type = "button"; shut.setAttribute("aria-label", "Close"); shut.addEventListener("click", () => { show(null); box.focus({ preventScroll: true }); });
      acts.append(page, way); card.append(shut, el("p", "map-note", v.note), name, ...(v.summary ? [el("p", "map-sum", v.summary)] : []), acts);
      box.append(card);
      // Slide the map along if the card would cover the pin, or the pin is at the very edge.
      const [x, y] = screen(v.x, v.y), c = card.getBoundingClientRect(), b = box.getBoundingClientRect();
      if ((x < c.right - b.left + 16 && y > c.top - b.top - 40) || x < 40 || y < 40 || x > wide - 40 || y > high - 40) go(c.width > wide * 0.6 ? { ...view, x: v.x, y: v.y + (c.height / 2 + 8) / view.k } : { ...view, x: v.x - c.width / 2 / view.k });
    }
    later();
  }

  function draw() {
    if (!wide) return;
    drawStreets();
    const taken = [];
    drawPins(taken); nameStreets(taken); tell();
  }
  function tell() {
    const list = seen(), here = list.filter((v) => { const [x, y] = screen(v.x, v.y); return x >= 0 && y >= 0 && x <= wide && y <= high; }).length;
    const text = !list.length ? "No venues match the filters." : here === list.length ? `${here} ${here === 1 ? "venue" : "venues"} on the map.` : `${here} of ${list.length} venues in view.`;
    if (say.firstChild?.textContent === `${text} `) return;
    say.replaceChildren(`${text} `);
    if (here < list.length) { const all = el("button", "link", "Show them all"); all.type = "button"; all.addEventListener("click", () => fit(seen())); say.append(all); }
  }

  /* Moving about. The page still scrolls normally over the map: it takes Ctrl to zoom with a wheel, and two fingers on a touchscreen. */
  let hinting;
  const nudge = (text) => { hint.textContent = text; hint.hidden = false; clearTimeout(hinting); hinting = setTimeout(() => { hint.hidden = true; }, 1400); };
  const spot = (e) => { const b = box.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const mac = /Mac/.test(navigator.platform);
  box.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) { nudge(`Hold ${mac ? "⌘" : "Ctrl"} and scroll to zoom`); return; }
    e.preventDefault(); zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 20 : 1), -120, 120) * 0.005), ...spot(e), false);
  }, { passive: false });
  let drag = null;
  box.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch" && e.button === 0 && (e.target === canvas || e.target === pins)) { moving++; drag = { x: e.clientX, y: e.clientY, far: 0 }; box.setPointerCapture(e.pointerId); } });
  box.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY, far: drag.far + Math.abs(dx) + Math.abs(dy) }; box.classList.add("held");
    set({ ...view, x: view.x - dx / view.k, y: view.y - dy / view.k });
  });
  const drop = () => { if (drag && drag.far < 4) show(null); drag = null; box.classList.remove("held"); };
  box.addEventListener("pointerup", drop); box.addEventListener("pointercancel", drop);
  box.addEventListener("dblclick", (e) => { if (e.target === canvas || e.target === pins) zoom(2, ...spot(e)); });
  let pinch = null;
  const fingers = (e) => { const [a, b] = [spot(e.touches[0]), spot(e.touches[1])]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  box.addEventListener("touchstart", (e) => { if (e.touches.length === 2) { e.preventDefault(); moving++; pinch = fingers(e); hint.hidden = true; } }, { passive: false });
  box.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 2 || !pinch) { if (e.touches.length === 1 && !e.target.closest(".map-card")) nudge("Use two fingers to move the map"); return; }
    e.preventDefault();
    const now = fingers(e);
    set({ ...view, x: view.x - (now.x - pinch.x) / view.k, y: view.y - (now.y - pinch.y) / view.k });
    zoom(now.d / pinch.d, now.x, now.y, false); pinch = now;
  }, { passive: false });
  box.addEventListener("touchend", (e) => { if (e.touches.length < 2) pinch = null; });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) { show(null); box.focus({ preventScroll: true }); }
    if (e.target !== box || e.ctrlKey || e.metaKey || e.altKey) return;
    const by = 90 / view.k, moves = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    if (moves[e.key]) { e.preventDefault(); go({ ...view, x: view.x + moves[e.key][0], y: view.y + moves[e.key][1] }); }
    if (e.key === "+" || e.key === "=") zoom(1.8);
    if (e.key === "-") zoom(1 / 1.8);
  });

  const start = (glide) => { const list = seen(); if (open && open.row.hidden) show(null); fit(list.length === venues.length ? core(list) : list, glide); later(); };
  dark.addEventListener("change", () => { readColours(); later(); });
  readColours();
  await document.fonts?.load(`750 15px Archivo`).catch(() => {});
  new ResizeObserver(() => { const first = !wide; wide = box.clientWidth; high = box.clientHeight; if (first) start(false); else later(); }).observe(box);
  return { refresh: () => start(true) };
}
