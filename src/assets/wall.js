// Lines up the wall on the home page. Every name keeps its size, which shows the
// venue's capacity. The letters in a row are widened a little, all by the same
// amount, until the row is full, so each box has the same space on both sides.
export const NARROW = 62, WIDE = 100;

/** Splits boxes into rows. Each box has its width with the letters at NARROW and at WIDE; each row comes back with how far between the two (0 to 1) fills it, or 1 if even that falls short. */
export function rowsOf(boxes, width, gap, aim = 0.15) {
  const best = [{ cost: 0 }];
  for (let end = 1; end <= boxes.length; end++) {
    let narrow = -gap, extra = 0;
    for (let start = end - 1; start >= 0; start--) {
      narrow += boxes[start].narrow + gap; extra += boxes[start].wide - boxes[start].narrow;
      // Too wide even at the narrowest. A box alone is let through: its name can wrap.
      if (narrow > width && start < end - 1) break;
      const need = narrow >= width || !extra ? 0 : (width - narrow) / extra, cost = best[start].cost + (need - aim) ** 2;
      if (!best[end] || cost < best[end].cost) best[end] = { cost, start, fill: Math.min(1, need) };
    }
  }
  const rows = [];
  for (let end = boxes.length; end > 0; end = best[end].start) rows.unshift({ start: best[end].start, end, fill: best[end].fill });
  return rows;
}

export async function straighten(wall) {
  const items = [...wall.children], names = items.map((li) => li.querySelector("b"));
  await document.fonts.load("820 20px Archivo").catch(() => {});
  let last;
  const lay = () => {
    const width = wall.getBoundingClientRect().width;
    if (!width || width === last) return;
    last = width;
    wall.classList.add("measuring");
    const widths = () => items.map((li) => li.getBoundingClientRect().width);
    const at = (stretch) => { names.forEach((b) => { b.style.fontStretch = `${stretch}%`; }); return widths(); };
    const narrow = at(NARROW), wide = at(WIDE), gap = parseFloat(getComputedStyle(wall).columnGap) || 0;
    const rows = rowsOf(items.map((_, i) => ({ narrow: narrow[i], wide: wide[i] })), width, gap);
    const set = () => { for (const { start, end, fill } of rows) for (let i = start; i < end; i++) names[i].style.fontStretch = `${(NARROW + (WIDE - NARROW) * fill).toFixed(2)}%`; return widths(); };
    const sum = (list, { start, end }) => list.slice(start, end).reduce((a, b) => a + b, 0);
    // Letters don't widen quite evenly, so see how far off each row came out and correct it.
    let now = set();
    for (let go = 0; go < 2; go++) {
      for (const r of rows) if (r.fill > 0 && r.fill < 1) r.fill = Math.max(0, Math.min(1, r.fill + (width - (r.end - r.start - 1) * gap - sum(now, r)) / (sum(wide, r) - sum(narrow, r))));
      now = set();
    }
    wall.classList.remove("measuring");
    for (const row of rows) for (let i = row.start; i < row.end; i++) {
      const { start, end } = row, alone = end - start === 1, squeeze = Math.min(1, (width - (end - start - 1) * gap) / sum(now, row));
      names[i].style.whiteSpace = alone ? "" : "nowrap";
      // A hair under, so that rounding never pushes the last box to the next row; growing takes it up.
      items[i].style.flexBasis = alone ? "100%" : `${(now[i] * squeeze - 0.3).toFixed(2)}px`;
    }
  };
  new ResizeObserver(lay).observe(wall);
}
