// The map of venues. The streets are a drawing kept with the site (map.json, made
// by tools/make-map.py), so nothing is asked of anyone else. It shows whichever
// venues the list is showing.
//
// The streets are painted once onto a canvas a bit bigger than the map, and that
// picture is slid and stretched while the map moves. A sharp one replaces it when
// the map comes to rest, so moving stays smooth and names don't flicker.
const FONT = "Archivo, 'Helvetica Neue', Arial, sans-serif";
const MAX = 2.2, SPARE = 0.25; // pixels per map unit, a unit being half a metre; and how far the picture reaches past each edge
const SQUARE = 11, NEAR = 28; // a square in a shared marker, and how close venues get before they share one
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/** Turns the file's steps from point to point back into points. */
export function points(steps) {
  const out = [];
  for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) out.push([x += steps[i], y += steps[i + 1]]);
  return out;
}
/** Venues too close together to tell apart on screen, gathered into groups. */
export function gather(spots, gap) {
  let groups = spots.map((s) => ({ x: s.x, y: s.y, all: [s] }));
  for (;;) {
    let best = null;
    groups.forEach((a, i) => groups.slice(i + 1).forEach((b) => { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < gap && (!best || d < best.d)) best = { a, b, d }; }));
    if (!best) return groups;
    const all = [...best.a.all, ...best.b.all], mid = (k) => all.reduce((n, s) => n + s[k], 0) / all.length;
    groups = groups.map((g) => (g === best.a ? { x: mid("x"), y: mid("y"), all } : g)).filter((g) => g !== best.b);
  }
}
/** The middle of town: leaves out anything far from the rest, so one distant venue doesn't shrink everything. */
export function core(venues) {
  const mid = (key) => venues.map((v) => v[key]).sort((a, b) => a - b)[venues.length >> 1];
  const x = mid("x"), y = mid("y"), far = venues.map((v) => Math.hypot(v.x - x, v.y - y)), usual = [...far].sort((a, b) => a - b)[Math.floor(venues.length * 0.75)];
  return venues.filter((_, i) => far[i] <= Math.max(usual * 2.5, 2000));
}
/** The point a given distance along a line. */
export function along(line, d) {
  const i = clamp(line.at.findIndex((n) => n >= d), 1, line.at.length - 1), [a, b] = [line.pts[i - 1], line.pts[i]], part = (d - line.at[i - 1]) / (line.at[i] - line.at[i - 1] || 1);
  return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const hits = ([a, b, c, d], list) => list.some(([e, f, g, h]) => a < g && c > e && b < h && d > f);
const measured = (steps, more) => {
  const pts = points(steps), at = [0], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, at, long: at.at(-1), edge: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], ...more };
};

export async function startMap(section, rows) {
  const { base } = document.body.dataset, box = section.querySelector(".map"), say = section.querySelector("[data-map-says]");
  const response = await fetch(`${base}assets/map.json`);
  if (!response.ok) throw new Error(`map.json: ${response.status}`);
  const data = await response.json(), [left, top, right, bottom] = data.box;
  const place = (lng, lat) => ({ x: (lng - data.at[0]) * data.scale[0], y: (data.at[1] - lat) * data.scale[1] });
  const venues = rows.filter((r) => r.dataset.at).map((row) => {
    const [lat, lng] = row.dataset.at.split(",").map(Number), pick = (s) => row.querySelector(s)?.textContent.trim() ?? "";
    return { row, lat, lng, ...place(lng, lat), name: row.dataset.name, href: row.querySelector("a").href, summary: pick(".row-sum"), area: pick(".row-area"), note: [pick(".row-type"), pick(".row-area")].filter(Boolean).join(", "), paper: [...row.classList].find((c) => c.startsWith("stock-")) };
  });
  const roads = data.roads.map(([level, n, steps]) => measured(steps, { level, name: data.names[n] }));
  const byLevel = [0, 1, 2, 3].map((l) => roads.filter((r) => r.level === l));
  const named = [...data.flows.map(([name, steps]) => measured(steps, { level: "water", name })), ...roads.filter((r) => r.name).sort((a, b) => a.level - b.level || b.long - a.long)];
  const shapes = (list) => { const p = new Path2D(); for (const steps of list.flat()) { points(steps).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); } return p; };
  const water = shapes(data.water), green = shapes(data.green), rail = data.rail.map((steps) => measured(steps));

  const canvas = el("canvas"), pins = el("div", "pins"), hint = el("p", "map-hint"), tools = el("div", "map-tools");
  canvas.setAttribute("aria-hidden", "true"); hint.hidden = true;
  const button = (label, text, press) => { const b = el("button", "", text); b.type = "button"; b.setAttribute("aria-label", label); b.title = label; b.addEventListener("click", press); tools.append(b); };
  button("Zoom in", "+", () => zoom(1.8)); button("Zoom out", "−", () => zoom(1 / 1.8));
  box.replaceChildren(canvas, pins, tools, hint);
  const pen = canvas.getContext("2d"), dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
  let view = { x: 0, y: 0, k: 0.1 }, painted = null, paintedAt = 0, wide = 0, high = 0, open = null, colour, waiting = 0, settling, motion = null, last = 0;
  // On a map that has the page to itself, a wheel or one finger moves the map. Anywhere else they must still scroll the page.
  const whole = () => box.classList.contains("whole");
  let inside = false;

  const readColours = () => { const s = getComputedStyle(section); colour = Object.fromEntries(["land", "water", "green", "road", "edge", "text", "rail", "place", "wet"].map((n) => [n, s.getPropertyValue(`--map-${n}`).trim()])); };
  const seen = () => venues.filter((v) => !v.row.hidden);
  const screen = (x, y, v = view) => [(x - v.x) * v.k + wide / 2, (y - v.y) * v.k + high / 2];

  /* Moving. The view never leaves the drawing. */
  const least = () => Math.max(wide / (right - left), high / (bottom - top));
  const inBounds = (v) => { const k = clamp(v.k, least(), MAX), w = wide / 2 / k, h = high / 2 / k; return { k, x: clamp(v.x, left + w, right - w), y: clamp(v.y, top + h, bottom - h) }; };
  function set(next) { view = inBounds(next); wake(); }
  const wake = () => { waiting ||= requestAnimationFrame(frame); };
  function frame(now) {
    waiting = 0;
    if (!wide) return;
    const gone = clamp(now - last, 1, 40); last = now;
    if (motion && motion(now, gone) === false) motion = null;
    show();
    if (motion) wake();
  }
  const move = (step) => { motion = step; last = performance.now(); wake(); };
  /** Glides to a view, or jumps if less motion has been asked for. */
  let bound = null;
  function go(next) {
    const from = { ...view }, start = performance.now(), to = inBounds(next);
    if (still.matches || document.hidden) { motion = null; return set(to); }
    bound = to;
    move((now) => {
      const t = clamp((now - start) / 340, 0, 1), e = 1 - (1 - t) ** 3, k = from.k * (to.k / from.k) ** e;
      // Move in step with the zoom, so the target drifts straight to the middle.
      const part = Math.abs(to.k / from.k - 1) < 1e-3 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
      view = inBounds({ k, x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
      if (t === 1) bound = null;
      return t < 1;
    });
  }
  const about = (k, px, py) => ({ k, x: view.x + (px - wide / 2) * (1 / view.k - 1 / k), y: view.y + (py - high / 2) * (1 / view.k - 1 / k) });
  /** Zooms about a point. Quick presses and turns of the wheel add up instead of cutting each other short. */
  let aim = null;
  function zoom(by, px = wide / 2, py = high / 2) {
    const target = clamp((motion && aim ? aim.k : view.k) * by, least(), MAX);
    if (still.matches) return set(about(target, px, py));
    aim = { k: target, px, py }; bound = null;
    move((_, gone) => {
      const k = view.k * (aim.k / view.k) ** (1 - Math.exp(-gone / 75)), done = Math.abs(aim.k / k - 1) < 0.004;
      view = inBounds(about(done ? aim.k : k, aim.px, aim.py));
      if (done) aim = null;
      return !done;
    });
  }
  const stop = () => { motion = null; aim = null; bound = null; };
  function fit(list, glide = true) {
    if (!list.length || !wide) return;
    const xs = list.map((v) => v.x), ys = list.map((v) => v.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), side = Math.min(110, wide * 0.12);
    const next = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min((wide - side * 2) / Math.max(x1 - x0, 1), (high - 110) / Math.max(y1 - y0, 1), 0.5) };
    aim = null;
    if (glide) go(next); else { stop(); set(next); }
  }

  /** Puts everything where the view says, repainting only when the picture won't stretch that far. */
  function show() {
    const s = painted && view.k / painted.k, shift = painted && [(painted.x - view.x) * view.k, (painted.y - view.y) * view.k];
    const covers = painted && painted.wide === wide && painted.high === high && Math.abs(shift[0]) <= wide * ((0.5 + SPARE) * s - 0.5) && Math.abs(shift[1]) <= high * ((0.5 + SPARE) * s - 0.5);
    // Mid-zoom a soft picture beats a stutter, so it is stretched a long way before being redrawn.
    const busy = motion || hands.size, limit = busy ? 4 : 1.6;
    if (!painted || (!covers && !(busy && performance.now() - paintedAt < 150)) || s > limit || painted.wide !== wide || painted.high !== high) paint();
    else canvas.style.transform = `translate(${shift[0]}px, ${shift[1]}px) scale(${s})`;
    if (painted.k !== view.k || painted.stale) { clearTimeout(settling); settling = setTimeout(() => { if (!motion && !hands.size) paint(); }, 130); }
    for (const m of markers) { const [x, y] = screen(m.x, m.y); m.pin.style.transform = `translate(${x}px, ${y}px)`; }
    if (card?.on) { const [x, y] = screen(card.on.x, card.on.y); card.box.style.transform = `translate(${x + card.dx}px, ${y + card.dy}px)`; }
    tell();
  }

  /* The streets */
  function paint() {
    clearTimeout(settling);
    if (!markers.length || arranged !== view.k) arrange();
    const dpr = Math.min(devicePixelRatio || 1, 2), k = view.k, w = wide * (1 + 2 * SPARE), h = high * (1 + 2 * SPARE), W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; canvas.style.left = `${-wide * SPARE}px`; canvas.style.top = `${-high * SPARE}px`; }
    canvas.style.transform = "none";
    painted = { ...view, wide, high }; paintedAt = performance.now();
    const near = [view.x - w / 2 / k, view.y - h / 2 / k, view.x + w / 2 / k, view.y + h / 2 / k], inView = (l) => l.edge[0] < near[2] && l.edge[2] > near[0] && l.edge[1] < near[3] && l.edge[3] > near[1];
    const stroke = (list, tint, width) => { pen.beginPath(); for (const l of list) if (inView(l)) l.pts.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y))); pen.strokeStyle = tint; pen.lineWidth = width; pen.stroke(); };
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = colour.land; pen.fillRect(0, 0, W, H);
    pen.setTransform(k * dpr, 0, 0, k * dpr, (w / 2 - view.x * k) * dpr, (h / 2 - view.y * k) * dpr);
    pen.lineJoin = "round"; pen.lineCap = "round";
    pen.fillStyle = colour.green; pen.fill(green, "evenodd"); pen.fillStyle = colour.water; pen.fill(water, "evenodd");
    // Widths in map units, but never thinner than a hairline on screen.
    const px = (metres, min) => Math.max(metres * 2, min / k), sizes = [[14, 2.6], [10, 1.7], [6, 0.8], [2.5, 0.8]], from = [0, 0, 0.09, 0.45];
    stroke(rail, colour.rail, px(0.8, 0.8));
    if (k > 0.3) for (const l of [2, 1, 0]) stroke(byLevel[l], colour.edge, px(...sizes[l]) + 2 / k);
    for (const l of [3, 2, 1, 0]) if (k > from[l]) stroke(byLevel[l], colour.road, px(...sizes[l]));
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    write(w, h, markers.flatMap((m) => m.takes.map(([a, b, c, d]) => { const x = (m.x - view.x) * k + w / 2, y = (m.y - view.y) * k + h / 2; return [x + a - 4, y + b - 4, x + c + 4, y + d + 4]; })), inView);
  }
  function write(w, h, taken, inView) {
    const k = view.k, at = (x, y) => [(x - view.x) * k + w / 2, (y - view.y) * k + h / 2], used = new Map();
    pen.textAlign = "center"; pen.textBaseline = "middle"; pen.lineJoin = "round";
    const put = (text, x, y, turn, tint, halo) => { pen.save(); pen.translate(x, y); pen.rotate(turn); pen.strokeStyle = halo; pen.lineWidth = 3.5; pen.strokeText(text, 0, 0); pen.fillStyle = tint; pen.fillText(text, 0, 0); pen.restore(); };
    // Parts of the city, until the streets themselves are readable.
    if (k < 0.6) {
      const size = k < 0.09 ? 13 : 16;
      pen.font = `750 ${size}px ${FONT}`; if ("fontStretch" in pen) pen.fontStretch = "semi-condensed";
      const said = new Set(markers.map((m) => m.says && m.says.toLowerCase()));
      for (const [name, px, py] of data.places) {
        if (said.has(name.toLowerCase())) continue;
        const [x, y] = at(px, py), half = pen.measureText(name).width / 2, spots = [0, -26, 26, -48, 48].map((dy) => [x - half - 6, y + dy - 11, x + half + 6, y + dy + 11]), r = spots.find((s) => !hits(s, taken));
        if (!r || x < 0 || y < 0 || x > w || y > h) continue;
        taken.push(r); put(name, x, (r[1] + r[3]) / 2, 0, colour.place, colour.land);
      }
      if ("fontStretch" in pen) pen.fontStretch = "normal";
    }
    const from = { 0: 0.13, 1: 0.24, 2: 0.55, 3: 0.95, water: 0.07 };
    for (const s of named) {
      if (k < from[s.level] || s.long * k < 50 || !inView(s)) continue;
      const wet = s.level === "water", main = s.level < 2;
      pen.font = `${wet ? "italic 450" : main ? 600 : 450} ${main ? 12 : 11.5}px ${FONT}`;
      const tw = pen.measureText(s.name).width, half = tw / 2 / k;
      if (tw * 1.1 > s.long * k) continue;
      // Try the middle first, then further and further out, wherever the street runs straight enough to write on.
      const every = 90 / k, tries = [s.long / 2];
      for (let d = every; d < s.long / 2 - half; d += every) tries.push(s.long / 2 + d, s.long / 2 - d);
      for (const d of tries) {
        if (d < half || d > s.long - half) continue;
        const a = along(s, d - half), b = along(s, d + half), m = along(s, d), [x, y] = at(...m), flat = Math.hypot(b[0] - a[0], b[1] - a[1]) * k;
        if (flat < tw * 0.97 || Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2) * k > 5 || x < 0 || y < 0 || x > w || y > h) continue;
        let turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (turn > Math.PI / 2) turn -= Math.PI; else if (turn < -Math.PI / 2) turn += Math.PI;
        // Boxes along the text rather than one round it, so slanting names can sit close together.
        const parts = Math.max(1, Math.ceil(tw / 16)), boxes = [...Array(parts).keys()].map((i) => { const o = ((i + 0.5) / parts - 0.5) * tw, cx = x + Math.cos(turn) * o, cy = y + Math.sin(turn) * o; return [cx - 10, cy - 10, cx + 10, cy + 10]; });
        if (boxes.some((r) => hits(r, taken)) || (used.get(s.name) ?? []).some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 420)) continue;
        taken.push(...boxes); used.set(s.name, [...(used.get(s.name) ?? []), [x, y]]);
        put(s.name, x, y, turn, wet ? colour.wet : colour.text, wet ? colour.water : colour.road);
      }
    }
  }

  /* The venues. How they group and where their names go depends on the zoom alone, so sliding the map about never reshuffles them. */
  let markers = [], arranged = 0, card = null;
  const widths = new Map(), sideOf = new Map(), kept = new Map();
  const nameWidth = (name) => { if (!widths.has(name)) { const probe = el("span", "", name), pin = el("div", "pin"); probe.style.visibility = "hidden"; pin.append(probe); pins.append(pin); widths.set(name, probe.offsetWidth); pin.remove(); } return widths.get(name); };
  function arrange() {
    const k = arranged = view.k, groups = gather(seen().map((v) => ({ v, x: v.x * k, y: v.y * k })), k >= MAX * 0.98 ? 0 : NEAR), taken = [], keep = new Set();
    const list = groups.map((g) => {
      const all = g.all.map((s) => s.v), one = all.length === 1 ? all[0] : null, across = one ? 1 : all.length === 4 ? 2 : Math.min(3, all.length), down = Math.ceil(all.length / across);
      const w = one ? 9 : (across * (SQUARE + 2) + 8) / 2, h = one ? 9 : (down * (SQUARE + 2) + 8) / 2, area = all[0].area;
      return { g, all, one, across, w, h, name: one ? one.name : area && all.every((v) => v.area === area) ? area : "", key: all.map((v) => v.href).sort().join(" ") };
    });
    for (const { g, w, h } of list) taken.push([g.x - w - 1, g.y - h - 1, g.x + w + 1, g.y + h + 1]);
    // Venues' names first, then the area over a group. Each goes back where it was last time if it still fits.
    const rank = (m) => (m.one && m.one === open ? 0 : m.one ? 1 : 2);
    const areas = new Set(); // each area is named once
    markers = list.sort((a, b) => rank(a) - rank(b) || a.g.y - b.g.y).map((m) => {
      const { g, w, h, one, all, key } = m, name = one || !areas.has(m.name) ? m.name : "", takes = [[-w, -h, w, h]];
      let pin = kept.get(key);
      if (!pin) {
        pin = el("button", one ? `pin ${one.paper}` : "pin many"); pin.type = "button";
        const mark = el("i");
        if (!one) { mark.style.gridTemplateColumns = `repeat(${m.across}, ${SQUARE}px)`; mark.append(...all.map((v) => el("b", v.paper))); }
        pin.append(mark, el("span", "", m.name)); pin.style.setProperty("--w", `${w}px`); pin.style.setProperty("--h", `${h}px`);
        pin.setAttribute("aria-label", one ? one.name : `${all.length} venues${m.name ? ` in ${m.name}` : ""}: ${all.map((v) => v.name).join(", ")}`);
        pin.addEventListener("click", () => (one ? choose(one) : choices(all, { x: g.x / k, y: g.y / k })));
        kept.set(key, pin);
      }
      keep.add(key);
      if (!pin.isConnected) pins.append(pin);
      pin.classList.toggle("on", Boolean(one && one === open));
      let side = "";
      if (name) {
        const t = nameWidth(name), gap = 3, spots = { right: [w + gap, -13, w + gap + t, 13], left: [-w - gap - t, -13, -w - gap, 13], below: [-t / 2, h + gap, t / 2, h + gap + 26], above: [-t / 2, -h - gap - 26, t / 2, -h - gap] };
        const [sx, sy] = screen(g.x / k, g.y / k), onMap = sx > 0 && sx < wide && sy > 0 && sy < high;
        const free = (s) => { const [a, b, c, d] = spots[s]; return !hits([g.x + a, g.y + b, g.x + c, g.y + d], taken) && (!onMap || (sx + a > 2 && sx + c < wide - 2 && sy + b > 2 && sy + d < high - 2)); };
        side = [sideOf.get(key), "right", "left", "below", "above"].find((s) => s && free(s)) ?? "";
        if (side) { const [a, b, c, d] = spots[side]; sideOf.set(key, side); taken.push([g.x + a, g.y + b, g.x + c, g.y + d]); takes.push(spots[side]); if (!one) areas.add(name); }
        pin.dataset.side = side || (sx > wide / 2 ? "left" : "right");
      }
      pin.classList.toggle("quiet", !side);
      return { x: g.x / k, y: g.y / k, pin, takes, says: side && name };
    });
    for (const [key, pin] of kept) if (!keep.has(key)) { if (pin === document.activeElement) box.focus({ preventScroll: true }); pin.remove(); kept.delete(key); }
  }

  /* The card: one venue, or the names behind a shared marker. Beside the marker where there is room, along the bottom on a phone. */
  function shut() { card?.box.remove(); card = null; if (open) { open = null; arrange(); } wake(); }
  function lay(cardBox, at, label) {
    const close = el("button", "map-shut", "×"); close.type = "button"; close.setAttribute("aria-label", "Close"); close.addEventListener("click", () => { shut(); box.focus({ preventScroll: true }); });
    cardBox.prepend(close); cardBox.setAttribute("role", "group"); cardBox.setAttribute("aria-label", label);
    card?.box.remove(); box.append(cardBox); card = { box: cardBox };
    const w = cardBox.offsetWidth, h = cardBox.offsetHeight, to = bound ?? view, [x, y] = screen(at.x, at.y, to);
    if (wide < 640) { cardBox.classList.add("low"); const room = high - cardBox.offsetHeight; if (y > room - 50 || y < 40 || x < 30 || x > wide - 30) go({ ...to, x: at.x, y: at.y + (high / 2 - room / 2) / to.k }); else wake(); return; }
    const below = y < h + 40 && y < high / 2;
    Object.assign(card, { on: at, dx: -Math.min(44, w / 2), dy: below ? 24 : -h - 24 });
    // Slide the map just enough to bring the whole card in.
    const l = x + card.dx, t = y + card.dy, sx = l < 14 ? l - 14 : l + w > wide - 76 ? l + w - wide + 76 : 0, sy = t < 14 ? t - 14 : t + h > high - 14 ? t + h - high + 14 : 0;
    if (sx || sy) go({ ...to, x: to.x + sx / to.k, y: to.y + sy / to.k }); else wake();
  }
  function choose(v) {
    open = v;
    // Close enough in for the venue to stand on its own.
    const others = seen().filter((o) => o !== v), gap = Math.min(...others.map((o) => Math.hypot(o.x - v.x, o.y - v.y)));
    const need = Math.min(MAX, (NEAR * 1.35) / Math.max(gap, 1));
    if (others.length && need > view.k) go({ k: need, x: v.x, y: v.y }); else arrange();
    const c = el("div", `map-card stock ${v.paper}`), name = el("a", "map-name", v.name), acts = el("p", "map-acts"), page = el("a", "", "Open the page"), way = el("a", "", "Directions");
    name.href = page.href = v.href; way.href = `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}`; way.rel = "noopener"; way.target = "_blank";
    acts.append(page, way); c.append(el("p", "map-note", v.note), name, ...(v.summary ? [el("p", "map-sum", v.summary)] : []), acts);
    lay(c, v, v.name);
  }
  function choices(all, at) {
    open = null;
    const c = el("div", "map-card map-list"), list = el("ul");
    for (const v of [...all].sort((a, b) => a.y - b.y)) { const li = el("li"), b = el("button", v.paper, v.name); b.type = "button"; b.addEventListener("click", () => { choose(v); card.box.querySelector(".map-name").focus({ preventScroll: true }); }); li.append(b); list.append(li); }
    c.append(el("p", "map-note", `${all.length} venues here`), list); lay(c, at, "Venues here"); list.querySelector("button").focus({ preventScroll: true });
  }

  let told = "";
  function tell() {
    const list = seen(), here = list.filter((v) => { const [x, y] = screen(v.x, v.y); return x >= 0 && y >= 0 && x <= wide && y <= high; }).length;
    const text = !list.length ? "No venues match the filters." : here === list.length ? `${here} ${here === 1 ? "venue" : "venues"} on the map.` : `${here} of ${list.length} venues in view.`;
    if (told === text) return;
    told = text; say.replaceChildren(`${text} `);
    if (here < list.length) { const all = el("button", "link", "Show them all"); all.type = "button"; all.addEventListener("click", () => fit(seen())); say.append(all); }
  }

  /* Hands on the map. It can be picked up anywhere, names and markers included. */
  const hands = new Map(), spot = (e) => { const b = box.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  let hinting, travelled = 0, speed = [0, 0], moved = 0, tapped = null, grip = null;
  const nudge = (text) => { hint.textContent = text; hint.hidden = false; clearTimeout(hinting); hinting = setTimeout(() => { hint.hidden = true; }, 1200); };
  const free = (e) => !e.target.closest(".map-card, .map-tools");
  const gripOf = () => { const [a, b] = [...hands.values()]; return b ? { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 } : { x: a[0], y: a[1], d: 0 }; };
  box.addEventListener("pointerdown", (e) => {
    if (!free(e) || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (!hands.size) { travelled = 0; speed = [0, 0]; }
    stop(); inside = e.pointerType === "mouse"; hands.set(e.pointerId, spot(e)); grip = gripOf(); moved = performance.now();
  });
  box.addEventListener("pointermove", (e) => {
    if (!hands.has(e.pointerId)) return;
    const was = grip; hands.set(e.pointerId, spot(e)); grip = gripOf();
    if (e.pointerType === "touch" && !whole() && hands.size < 2) return;
    const dx = grip.x - was.x, dy = grip.y - was.y, now = performance.now(), gone = Math.max(now - moved, 1);
    travelled += Math.abs(dx) + Math.abs(dy);
    if (travelled < 5 && hands.size < 2) { grip = was; travelled = Math.hypot(grip.x - hands.get(e.pointerId)[0], grip.y - hands.get(e.pointerId)[1]); return; }
    if (!box.hasPointerCapture(e.pointerId)) { box.setPointerCapture(e.pointerId); box.classList.add("held"); }
    speed = [speed[0] * 0.6 + (dx / gone) * 0.4, speed[1] * 0.6 + (dy / gone) * 0.4]; moved = now;
    const slid = { ...view, x: view.x - dx / view.k, y: view.y - dy / view.k };
    view = inBounds(slid);
    if (hands.size > 1 && was.d) view = inBounds(about(clamp(view.k * (grip.d / was.d), least(), MAX), grip.x, grip.y));
    wake();
  });
  const letGo = (e) => {
    if (!hands.delete(e.pointerId)) return;
    if (hands.size) { grip = gripOf(); speed = [0, 0]; return; }
    box.classList.remove("held");
    if (travelled < 5) {
      if (e.type === "pointercancel" || (e.target !== canvas && e.target !== pins && e.target !== box)) return;
      const [x, y] = spot(e), now = performance.now();
      if (tapped && now - tapped.now < 320 && Math.hypot(tapped.x - x, tapped.y - y) < 30) { tapped = null; zoom(2, x, y); } else { tapped = { now, x, y }; if (card) shut(); }
      return;
    }
    // Let go while still moving and it glides on a little.
    if (performance.now() - moved < 60 && Math.hypot(...speed) > 0.15 && !still.matches) move((_, gone) => { view = inBounds({ ...view, x: view.x - (speed[0] * gone) / view.k, y: view.y - (speed[1] * gone) / view.k }); speed = speed.map((n) => n * Math.exp(-gone / 180)); return Math.hypot(...speed) > 0.02; });
    else wake();
    show();
  };
  box.addEventListener("pointerup", letGo); box.addEventListener("pointercancel", letGo);
  // A drag that ends over a marker isn't a press on it.
  box.addEventListener("click", (e) => { if (travelled >= 5 && free(e)) { e.preventDefault(); e.stopPropagation(); travelled = 0; } }, true);
  box.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !hands.size) inside = false; });
  // Tabbing to a marker that is out of sight brings it in.
  pins.addEventListener("focusin", ({ target }) => {
    const m = markers.find((o) => o.pin === target), [x, y] = m ? screen(m.x, m.y, bound ?? view) : [];
    if (m && target.matches(":focus-visible") && (x < 20 || y < 20 || x > wide - 20 || y > high - 20)) go({ ...(bound ?? view), x: m.x, y: m.y });
  });
  box.addEventListener("dragstart", (e) => e.preventDefault());
  box.addEventListener("wheel", (e) => {
    if (!free(e) && !e.ctrlKey) return;
    if (!whole() && !inside && !e.ctrlKey && !e.metaKey) { nudge("Click the map, then scroll to zoom"); return; }
    e.preventDefault(); zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 33 : 1) * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 4 : 1), -240, 240) * 0.0028), ...spot(e));
  }, { passive: false });
  // Without a page to itself the map leaves one finger to scroll the page, and takes two.
  const two = (e) => { if (!whole() && !e.target.closest(".map-card")) { if (e.touches.length > 1) { e.preventDefault(); hint.hidden = true; } else if (e.type === "touchmove") nudge("Use two fingers to move the map"); } };
  box.addEventListener("touchstart", two, { passive: false }); box.addEventListener("touchmove", two, { passive: false });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && card) { shut(); box.focus({ preventScroll: true }); }
    if (e.target !== box || e.ctrlKey || e.metaKey || e.altKey) return;
    const by = 110 / view.k, from = bound ?? view, moves = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    if (moves[e.key]) { e.preventDefault(); aim = null; go({ ...from, x: from.x + moves[e.key][0], y: from.y + moves[e.key][1] }); }
    if (e.key === "+" || e.key === "=") zoom(1.8);
    if (e.key === "-") zoom(1 / 1.8);
  });

  let before = "";
  function refresh(glide = true) {
    const list = seen(), now = list.map((v) => v.href).sort().join(" ");
    if (now === before) return;
    before = now;
    if (card) shut();
    arrange(); if (painted) painted.stale = true;
    if (list.length) fit(list.length === venues.length ? core(list) : list, glide);
    wake();
  }
  dark.addEventListener("change", () => { readColours(); if (wide) paint(); });
  readColours();
  await document.fonts?.load("750 15px Archivo").catch(() => {});
  new ResizeObserver(() => {
    const first = !wide; wide = box.clientWidth; high = box.clientHeight;
    if (!wide || !high) { wide = 0; return; }
    if (first && !before) refresh(false); else set(view);
  }).observe(box);
  return { refresh: () => { if (wide) refresh(); else before = before && " "; } };
}
