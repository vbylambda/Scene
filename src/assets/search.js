// The search box at the top of every page. It suggests as you type; pressing
// Enter opens the list of venues filtered by whatever was typed.
export const plain = (s) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const bare = (s) => plain(s).replace(/^the /, "");

/** How many letters have to change to turn a into b. */
function typos(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** What to suggest for some typed text. Each has a kind (venue, or the filter it sets), a label and a note. */
export function suggest(index, typed, most = 8) {
  const q = plain(typed);
  if (!q) return [];
  const words = q.split(" "), starts = (text) => ` ${text}`.includes(` ${q}`);
  const venue = (v, note) => ({ kind: "venue", slug: v.slug, label: v.name, paper: v.paper, note: note ?? [v.types[0], v.area].filter(Boolean).join(", ") });
  const byName = [], byOther = [], loose = [];
  for (const v of index) {
    const name = plain(v.name), other = (v.names ?? []).find((n) => starts(plain(n)));
    if (starts(name)) byName.push([bare(v.name).startsWith(q) || name.startsWith(q) ? 0 : 1, v]);
    else if (other) byOther.push(venue(v, `also known as ${other}`));
    else if (words.every((w) => plain([v.name, v.summary, v.area, v.address, ...v.types, ...(v.music ?? [])].filter(Boolean).join(" ")).includes(w))) loose.push(venue(v));
  }
  const filters = [["area", (v) => [v.area], "area"], ["type", (v) => v.types, "type"], ["music", (v) => v.music ?? [], "music"]].flatMap(([kind, of]) => {
    const n = new Map(), shown = new Map();
    for (const v of index) for (const [i, x] of of(v).entries()) { if (!x) continue; const label = kind === "type" ? v.groups?.[i] ?? x : x; shown.set(x, label); if (starts(plain(label))) n.set(x, (n.get(x) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ kind, value, label: shown.get(value), note: `${{ area: "area", type: "type of venue", music: "music" }[kind]}, ${count} ${count === 1 ? "venue" : "venues"}` }));
  });
  const found = [...byName.sort((a, b) => a[0] - b[0]).map(([, v]) => venue(v)), ...byOther, ...filters.slice(0, 3), ...loose];
  if (found.length || q.length < 4) return found.slice(0, most);
  // Nothing at all: perhaps a slip of the finger.
  const allowed = q.length > 5 ? 2 : 1;
  const near = (v) => Math.min(...[v.name, ...(v.names ?? [])].flatMap((n) => [bare(n), ...plain(n).split(" ").filter((w) => w.length > 3)]).map((n) => typos(q, n)));
  return index.map((v) => [near(v), v]).filter(([n]) => n <= allowed).sort((a, b) => a[0] - b[0]).slice(0, most).map(([, v]) => ({ ...venue(v), guess: true }));
}

export function startSearch(form) {
  const { base } = document.body.dataset, input = form.elements.q, list = form.querySelector("ul");
  let index, loading, items = [], active = -1;
  const load = () => (loading ??= fetch(`${base}assets/search.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((x) => { index = x; }).catch(() => { loading = null; }));
  const href = (s) => (s.kind === "venue" ? `${base}venues/${s.slug}/` : `${base}venues/?${s.kind}=${encodeURIComponent(s.value)}`);
  const mark = (n) => {
    active = n;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === n)));
    if (n < 0) input.removeAttribute("aria-activedescendant");
    else { input.setAttribute("aria-activedescendant", list.children[n].id); list.children[n].scrollIntoView({ block: "nearest" }); }
  };
  const show = (on) => { list.hidden = !on; input.setAttribute("aria-expanded", String(on && items.length > 0)); if (!on) mark(-1); };
  const draw = async () => {
    await load();
    if (!index || document.activeElement !== input) return;
    items = suggest(index, input.value);
    list.replaceChildren(...items.map((s, i) => {
      const li = document.createElement("li"), a = document.createElement("a"), note = document.createElement("span");
      li.id = `find-${i}`; li.role = "option"; if (s.paper) li.className = `stock-${s.paper}`;
      a.href = href(s); a.tabIndex = -1; a.textContent = s.label; note.textContent = s.guess ? `Did you mean this? ${s.note}` : s.note;
      a.append(note); li.append(a);
      return li;
    }));
    if (!items.length && plain(input.value)) {
      const li = document.createElement("li"); li.className = "nothing"; li.role = "option"; li.setAttribute("aria-disabled", "true"); li.textContent = "Nothing matches.";
      list.append(li);
    }
    mark(-1); show(list.children.length > 0);
  };
  input.addEventListener("focus", draw);
  input.addEventListener("input", draw);
  form.addEventListener("focusout", (e) => { if (!form.contains(e.relatedTarget)) show(false); });
  // Keep focus in the box while a suggestion is being clicked, or the list would close first.
  list.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") e.preventDefault(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !list.hidden) { e.preventDefault(); show(false); }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
      e.preventDefault();
      if (list.hidden) show(true);
      const n = items.length + 1;
      mark(((active + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
    }
  });
  form.addEventListener("submit", (e) => {
    const q = plain(input.value), only = items[active] ?? items.find((s) => s.kind === "venue" && bare(s.label) === q.replace(/^the /, "")) ?? (items[0]?.guess ? items[0] : null);
    if (!q) { e.preventDefault(); input.focus(); } else if (only) { e.preventDefault(); location.href = href(only); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    e.preventDefault(); input.focus(); input.select();
  });
}
