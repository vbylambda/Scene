// The Numbers page: following one venue through the figures, and the block of
// every venue drawn to scale at the end.
/** Fills a rectangle with boxes whose areas match their sizes, keeping each as square as it can. */
export function pack(items, x, y, w, h, value) {
  const boxes = [], left = [...items], add = (list) => list.reduce((n, i) => n + value(i), 0); let sum = add(left);
  while (left.length) {
    const down = w < h, side = down ? w : h, scale = (w * h) / sum;
    let row = [], area = 0, worst = Infinity;
    while (left.length) {
      const next = [...row, left[0]], a = area + value(left[0]) * scale, thick = a / side;
      const bad = Math.max(...next.map((i) => { const l = (value(i) * scale) / thick; return Math.max(l / thick, thick / l); }));
      if (bad > worst) break;
      row = next; area = a; worst = bad; left.shift();
    }
    const thick = area / side; let at = 0;
    for (const i of row) { const l = (value(i) * scale) / thick; boxes.push(down ? { i, x: x + at, y, w: l, h: thick } : { i, x, y: y + at, w: thick, h: l }); at += l; }
    if (down) { y += thick; h -= thick; } else { x += thick; w -= thick; }
    sum -= add(row);
  }
  return boxes;
}
const total = (list) => list.reduce((n, v) => n + v.size, 0);

function startRoom(room) {
  const says = document.getElementById("says"), all = [...room.children].map((a) => ({ a, size: Number(a.dataset.size), name: a.firstChild.textContent, shown: a.lastChild.textContent }));
  // They arrive grouped by category, biggest category first.
  const groups = Object.values(Object.groupBy?.(all, (v) => v.a.className) ?? all.reduce((m, v) => ({ ...m, [v.a.className]: [...(m[v.a.className] ?? []), v] }), {}));
  const biggest = all.reduce((a, b) => (b.size > a.size ? b : a)), everyone = total(all);
  const lay = () => {
    const w = room.clientWidth, h = Math.round(w * (w > 900 ? 0.6 : w > 560 ? 0.95 : 2.3));
    room.classList.add("laid"); room.style.height = `${h}px`;
    for (const { i: { a }, ...b } of pack(groups, 0, 0, w, h, total).flatMap((g) => pack(g.i, g.x, g.y, g.w, g.h, (v) => v.size))) {
      Object.assign(a.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      const strip = b.h < 32 && b.w > b.h * 2.5, [name, n] = a.children; a.classList.toggle("strip", strip); name.hidden = n.hidden = false;
      // The name goes as big as its box allows. In the smallest boxes the number goes first, then the name.
      const fits = (px) => {
        a.style.fontSize = `${px}px`;
        if (strip) return name.offsetWidth + n.offsetWidth + 6 <= a.clientWidth - 8 && name.offsetHeight <= a.clientHeight;
        return name.scrollWidth <= name.clientWidth && name.offsetHeight + (n.hidden ? 0 : n.offsetHeight + px * 0.22) <= a.clientHeight - parseFloat(getComputedStyle(a).paddingTop) * 2;
      };
      let lo = 10, hi = 120;
      if (!fits(lo)) { n.hidden = true; if (!fits(lo)) { name.hidden = true; continue; } }
      while (hi - lo > 1) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      a.style.fontSize = `${lo}px`;
    }
  };
  says.textContent = `Every venue drawn to scale. ${matchMedia("(hover: hover)").matches ? "Point at" : "Tap"} one to see how it compares.`;
  const tell = (e) => {
    const v = all.find((x) => x.a === e.target.closest("a")); if (!v) return;
    const times = Math.floor(biggest.size / v.size), to = document.createElement("a"); to.href = v.a.href; to.textContent = v.name;
    says.replaceChildren(to, ` holds ${v.shown}, ${v === biggest ? `or ${Math.round((v.size / everyone) * 100)}% of everyone` : times > 1 ? `and would fit into ${biggest.name} ${times} times` : `next to ${biggest.shown} at ${biggest.name}`}.`);
  };
  room.addEventListener("pointerover", tell); room.addEventListener("focusin", tell);
  // On a touch screen the first tap tells you about a venue, and a second one opens it.
  let tapped, touch = false;
  room.addEventListener("pointerdown", (e) => { touch = e.pointerType === "touch"; });
  room.addEventListener("click", (e) => { const a = e.target.closest("a"); if (touch && a && a !== tapped) { e.preventDefault(); tapped = a; tell(e); } touch = false; });
  let width = 0;
  new ResizeObserver(() => { if (room.clientWidth !== width) { width = room.clientWidth; lay(); } }).observe(room);
  document.fonts.ready.then(lay);
}

export function startNumbers(pick) {
  const tiles = [...document.querySelectorAll(".figure")], note = document.getElementById("followed"), room = document.getElementById("room");
  pick.closest("label").hidden = false;
  const follow = () => {
    const slug = pick.value; let n = 0;
    for (const t of tiles) { const on = t.dataset.who.split(" ").includes(slug); if (on) n++; t.classList.toggle("dim", Boolean(slug) && !on); }
    document.querySelectorAll("[data-v]").forEach((e) => e.classList.toggle("me", e.dataset.v === slug));
    note.textContent = slug ? `${pick.selectedOptions[0].textContent} is in ${n} of these ${tiles.length}. Its block is outlined.` : "";
  };
  pick.addEventListener("change", follow); follow();
  if (room) startRoom(room);
}
