// The public pages: shows the edit links to whoever has signed in on this
// device, and runs the search box, the filters on the list of venues and its map.
import { plain, startSearch } from "./search.js";
import { straighten } from "./wall.js";
export const TOKEN = "scene-github-token";
export function showOwner(root = document) {
  let on = false;
  try { on = Boolean(localStorage.getItem(TOKEN)); } catch { /* storage switched off */ }
  if (!on) return;
  root.querySelectorAll("[data-owner]").forEach((el) => { el.hidden = false; });
  root.querySelectorAll(".unwritten").forEach((el) => el.classList.add("owner"));
}
showOwner();
const find = document.querySelector(".find");
if (find) startSearch(find);

// The wall on the home page: a type's button picks out its venues, and pressing it again lets go.
const wall = document.querySelector(".wall");
if (wall) straighten(wall);
document.addEventListener("click", (e) => {
  const button = e.target.closest?.("[data-pick]"), wall = document.querySelector(".wall");
  if (!button) return;
  const on = button.getAttribute("aria-pressed") !== "true";
  for (const b of button.parentElement.children) b.setAttribute("aria-pressed", String(on && b === button));
  wall.classList.toggle("picking", on);
  for (const li of wall.children) li.classList.toggle("on", on && li.dataset.type === button.dataset.pick);
});

const mix = document.querySelector(".mix"), follow = document.getElementById("follow");
if (mix) import("./desk.js").then((m) => m.startDesk(mix));
if (follow) import("./numbers.js").then((m) => m.startNumbers(follow));

const form = document.querySelector(".filters");
if (form) {
  const list = document.querySelector(".rows"), rows = [...list.children], count = document.querySelector(".count span"), none = document.querySelector(".none");
  let map;
  const abc = new Map(rows.map((r, i) => [r, i]));
  const apply = () => {
    const f = Object.fromEntries(new FormData(form)), words = plain(f.q).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const r of rows) {
      const d = r.dataset, text = plain(d.find);
      const ok = words.every((w) => text.includes(w)) && (!f.type || d.type.split("|").includes(f.type)) && (!f.area || d.area === f.area) && (!f.music || d.music.split("|").includes(f.music));
      r.hidden = !ok;
      if (ok) shown++;
    }
    // Unknown capacities go last either way.
    const size = (r) => Number(r.dataset.capacity) || (f.sort === "big" ? -1 : Infinity);
    list.append(...[...rows].sort((a, b) => (f.sort === "big" ? size(b) - size(a) : f.sort === "small" ? (size(a) === size(b) ? 0 : size(a) - size(b)) : 0) || abc.get(a) - abc.get(b)));
    // The totals elsewhere count main categories only, so say how many of these are.
    const mainly = rows.filter((r) => !r.hidden && r.dataset.type.split("|")[0] === f.type).length;
    count.textContent = (shown === rows.length ? `${shown} venues` : `${shown} of ${rows.length} venues`) + (f.type && mainly < shown ? `, ${mainly || "none"} with ${f.type} as the main category` : "");
    none.hidden = shown > 0;
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    history.replaceState(null, "", (q.size ? `?${q}` : location.pathname) + location.hash);
    map?.refresh();
  };
  for (const [k, v] of new URLSearchParams(location.search)) {
    const el = form.elements[k];
    if (el && (el.tagName !== "SELECT" || [...el.options].some((o) => o.value === v))) el.value = v;
  }
  form.addEventListener("input", apply);
  form.addEventListener("submit", (e) => e.preventDefault());
  document.querySelector("[data-clear]").addEventListener("click", () => { form.reset(); apply(); });
  apply();

  // The map loads when it is nearly in view, as most visits never reach it.
  const section = document.getElementById("map"), link = document.querySelector("[data-to-map]");
  if (section) {
    section.hidden = link.hidden = false;
    new IntersectionObserver((seen, watch) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      import("./map.js").then((m) => m.startMap(section, rows)).then((m) => { map = m; }).catch(() => { section.querySelector(".map").textContent = "The map didn’t load. Reload the page to try again."; });
    }, { rootMargin: "500px" }).observe(section);
    if (location.hash === "#map") section.scrollIntoView();
  }
}
