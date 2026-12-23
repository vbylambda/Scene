// The Desk: six faders that find the closest venue. The page carries the venues
// and the scales as data; this moves the faders and lays out the answers.
/** Venues nearest to the faders that are set, closest first, and those without a score for one of them. */
export function closest(venues, want, { music = "", not } = {}) {
  const on = Object.keys(want).filter((k) => want[k]), plain = (v) => v.name.replace(/^the /i, "");
  const pool = venues.filter((v) => v.slug !== not && (!music || v.genres.includes(music))), can = (v) => on.every((k) => v.scores[k]);
  // Squaring makes one big miss count for more than several small ones.
  const list = pool.filter(can).map((v) => ({ v, off: on.reduce((n, k) => n + (v.scores[k] - want[k]) ** 2, 0), misses: on.filter((k) => v.scores[k] !== want[k]).length }))
    .sort((a, b) => a.off - b.off || a.misses - b.misses || plain(a.v).localeCompare(plain(b.v), "en-GB"));
  return { list, missing: pool.filter((v) => !can(v)) };
}
const MORE = { light: ["darker", "brighter"], space: ["roomier", "more packed"], finish: ["rawer", "more polished"], sound: ["weaker on sound", "stronger on sound"], mood: ["more laid-back", "more of a party"], discovery: ["more hidden", "more famous"] };
/** How b differs from a, biggest difference first: ["roomier", "a bit darker"]. */
export const differs = (a, b) => Object.keys(MORE).filter((k) => a[k] && b[k] && a[k] !== b[k]).sort((x, y) => Math.abs(b[y] - a[y]) - Math.abs(b[x] - a[x])).map((k) => (Math.abs(b[k] - a[k]) === 1 ? "a bit " : "") + MORE[k][b[k] > a[k] ? 1 : 0]);
const and = (l) => (l.length < 3 ? l.join(" and ") : `${l.slice(0, -1).join(", ")}, and ${l.at(-1)}`);
const el = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); return e; };

export function startDesk(root) {
  const { venues, base } = JSON.parse(document.getElementById("desk-data").textContent), $ = (id) => document.getElementById(id);
  const best = $("best"), wall = document.querySelector(".fits"), faders = [...root.querySelectorAll(".fader")], keys = faders.map((f) => f.dataset.k);
  const find = (slug) => venues.find((v) => v.slug === slug), link = (v) => { const a = el("a", "", v.name); a.href = `${base}venues/${v.slug}/`; return a; };
  const none = () => Object.fromEntries(keys.map((k) => [k, null]));
  const cards = new Map(venues.map((v) => { const a = link(v); a.replaceChildren(el("b", "", v.name), el("span")); return [v.slug, el("li", `stock stock-${v.colour}`, a)]; }));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // want: 1 to 5, or null for a fader left on Any. from: the venue the desk was loaded from.
  let want = { ...none(), light: 1, sound: 5, mood: 5 }, from = null, music = "", saving;
  const load = (v) => { from = v; want = { ...none(), ...v.scores }; };

  // The address holds the settings, so a desk can be sent to someone.
  const query = new URLSearchParams(location.search);
  if (query.size) {
    const v = find(query.get("from")), set = keys.filter((k) => /^[1-5]$/.test(query.get(k)));
    if (v) load(v);
    if (set.length) want = { ...none(), ...Object.fromEntries(set.map((k) => [k, Number(query.get(k))])) };
    if ([...$("music").options].some((o) => o.value === query.get("music"))) music = query.get("music");
  }
  const save = () => {
    const q = new URLSearchParams();
    if (from) q.set("from", from.slug);
    if (!from || keys.some((k) => want[k] !== (from.scores[k] ?? null))) for (const k of keys) if (want[k]) q.set(k, want[k]);
    if (music) q.set("music", music);
    history.replaceState(null, "", q.size ? `?${q}` : location.pathname);
  };

  const draw = () => {
    const on = keys.filter((k) => want[k]), { list, missing } = closest(venues, want, { music, not: from?.slug }), top = on.length ? list[0]?.v : null;
    // Solid where you set a fader; hollow, and following the venue, where you didn't.
    for (const f of faders) {
      const k = f.dataset.k, mine = want[k], its = top?.scores[k], at = mine ?? its ?? 3, y = (n) => `${(n - 1) * 25}%`, [gap, dot, input, knob] = f.querySelector(".slot").children;
      const off = Boolean(mine && its && mine !== its);
      f.classList.toggle("any", !mine); input.value = at; input.setAttribute("aria-valuetext", mine ? `${mine} out of 5` : "Any");
      knob.style.bottom = y(at); knob.textContent = mine ?? its ?? ""; gap.hidden = dot.hidden = !off;
      if (off) { dot.style.bottom = y(its); gap.style.bottom = y(Math.min(mine, its)); gap.style.height = `${Math.abs(mine - its) * 25}%`; }
      f.querySelector("button").setAttribute("aria-pressed", String(!mine));
    }
    const change = from ? differs(from.scores, want) : [];
    const ask = from ? (change.length ? `Like ${from.name}, but ${and(change)}` : `Closest to ${from.name}`) : on.length ? "Your closest match" : "Move a fader to start";
    root.className = `stock stock-${top?.colour ?? "place"} band mix`;
    if (top) {
      const diff = differs(want, top.scores);
      best.replaceChildren(el("p", "ask", ask), el("h1", "", link(top)), el("p", "summary", top.summary ?? ""), el("p", "why", ...(diff.length ? [el("span", "dot"), `${top.name} is ${and(diff)} than you asked for.`] : ["Matches every fader you set."])));
    } else best.replaceChildren(el("p", "ask", ask), el("h1", "", on.length ? "Nowhere yet" : "Anything goes"), el("p", "summary", on.length ? `No venue with these scores${music ? ` plays ${music}` : ""}.` : "Set one fader or all six, or start from somewhere you know."));

    // Every other venue, sized by how close it is, sliding to its new place.
    const was = new Map([...wall.children].map((li) => [li, li.getBoundingClientRect()]));
    wall.replaceChildren(...(top ? list.slice(1) : list).map(({ v, off }, i) => {
      const li = cards.get(v.slug), fit = top ? Math.exp(-(off - list[0].off) / (on.length * 1.3)) : 0.35;
      li.style.setProperty("--s", (1 + 2.1 * fit).toFixed(2));
      li.querySelector("span").textContent = top && i < 5 ? and(differs(want, v.scores).slice(0, 2)) || "Matches too" : "";
      return li;
    }));
    if (!still) for (const [li, a] of was) if (li.isConnected) {
      li.getAnimations().forEach((x) => x.cancel());
      const b = li.getBoundingClientRect();
      if (a.x !== b.x || a.y !== b.y) li.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: "none" }], { duration: 260, easing: "ease-out" });
    }
    const [title, hint] = $("others").children; title.textContent = top ? "Everywhere else" : "Every venue"; hint.hidden = !top;
    $("unscored").replaceChildren(...(missing.length ? ["Not placed, because a fader you set has no score for them yet: ", ...missing.flatMap((v, i) => (i ? [", ", link(v)] : [link(v)])), "."] : []));
    $("from").value = from?.slug ?? ""; $("music").value = music;
  };
  // Saved after a pause, as browsers limit how often the address can change.
  const move = () => { draw(); clearTimeout(saving); saving = setTimeout(save, 300); };

  for (const f of faders) {
    const k = f.dataset.k, input = f.querySelector("input"), set = () => { want[k] = Number(input.value); move(); };
    input.addEventListener("input", set); input.addEventListener("click", set);
    f.querySelector("button").addEventListener("click", () => { want[k] = want[k] ? null : Number(input.value); move(); });
  }
  const clear = () => { from = null; want = none(); };
  $("from").addEventListener("change", (e) => { const v = find(e.target.value); if (v) load(v); else clear(); move(); });
  $("music").addEventListener("change", (e) => { music = e.target.value; move(); });
  $("clear").addEventListener("click", () => { clear(); music = ""; move(); });
  $("random").addEventListener("click", () => { from = null; want = Object.fromEntries(keys.map((k) => [k, 1 + Math.floor(Math.random() * 5)])); move(); });
  draw();
}
