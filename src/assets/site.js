// The public pages: shows the edit links to whoever has signed in on this
// device, and runs the search box, the list of venues and its map.
import { startSearch } from "./search.js";
import { startVenues } from "./venues.js";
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

const venues = document.getElementById("venues");
if (venues) {
  let map;
  const rows = startVenues(venues, () => map?.refresh());
  // The map loads when it is nearly in view, as most visits never reach it.
  const section = document.getElementById("map");
  section.hidden = document.querySelector("[data-to-map]").hidden = false;
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    import("./map.js").then((m) => m.startMap(section, rows)).then((m) => { map = m; }).catch(() => { section.querySelector(".map").textContent = "The map didn’t load. Reload the page to try again."; });
  }, { rootMargin: "500px" }).observe(section);
  if (location.hash === "#map") section.scrollIntoView();
}
