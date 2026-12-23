// Builds the site into dist/. BASE is the folder it is served from.
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { aboutBody, deskBody, homeBody, numbersBody, page, searchIndex, venueBody, venuesBody, wordsIn } from "./render.js";
import { TYPES, withTypesNow } from "./schema.js";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFile(path, "utf8").catch((e) => { if (e.code === "ENOENT") return ""; throw e; });
const json = async (path) => { try { return JSON.parse(await readFile(path, "utf8")); } catch (e) { throw new Error(`${path.slice(ROOT.length)} can’t be read: ${e.message}`); } };

export async function loadVenues(root = ROOT) {
  const dirs = (await readdir(join(root, "venues"), { withFileTypes: true })).filter((d) => d.isDirectory());
  return Promise.all(dirs.map(async ({ name: slug }) => {
    const dir = join(root, "venues", slug), facts = withTypesNow(await json(join(dir, "facts.json")));
    if (!facts.name || !(facts.type in TYPES)) throw new Error(`venues/${slug}/facts.json needs a name, and a type that is one of: ${Object.keys(TYPES).join(", ")}`);
    return { slug, facts, writing: await read(join(dir, "writing.md")) };
  }));
}

export async function build({ root = ROOT, out = join(ROOT, "dist"), base = process.env.BASE ?? "/" } = {}) {
  if (!base.endsWith("/")) base += "/";
  const site = await json(join(root, "site.json"));
  site.repo = process.env.GITHUB_REPOSITORY ?? site.repo;
  site.branch = process.env.GITHUB_REF_NAME ?? site.branch;
  const venues = await loadVenues(root), ctx = { site, base, venues };
  await rm(out, { recursive: true, force: true });
  const put = async (path, options, file = "index.html") => {
    await mkdir(join(out, path), { recursive: true });
    await writeFile(join(out, path, file), page({ site, base, path, ...options }));
  };
  await put("", { body: homeBody({ ...ctx, text: await read(join(root, "pages/home.md")) }) });
  await put("venues/", { title: "Venues", body: venuesBody(ctx) });
  await put("desk/", { title: "Desk", description: "Set six faders to the night you want, and find the closest venue.", body: deskBody(ctx) });
  await put("numbers/", { title: "Numbers", body: numbersBody(ctx) });
  await put("about/", { title: "About", body: aboutBody({ ...ctx, text: await read(join(root, "pages/about.md")) }) });
  await put("edit/", { title: "Edit", script: "edit.js", body: `<div id="editor"><p class="wide">Opening the editor…</p><noscript><p class="wide">The editor needs JavaScript.</p></noscript></div>` });
  await put("", { title: "Not found", body: `<div class="wide top"><h1>Nothing here</h1></div><p class="wide lede">If you have only just added this page, give it a minute to go live. Otherwise try <a href="${base}venues/">the list of venues</a>.</p>` }, "404.html");
  for (const v of venues) {
    await put(`venues/${v.slug}/`, { title: v.facts.name, description: v.facts.summary, type: v.facts.type, body: venueBody({ ...ctx, v }) });
    for (const p of v.facts.photos ?? []) await cp(join(root, "venues", v.slug, p.file), join(out, "venues", v.slug, p.file));
  }
  await cp(join(root, "src/assets"), join(out, "assets"), { recursive: true });
  for (const f of ["schema.js", "writing.js", "render.js", "figures.js", "similar.js", "import.js", "github.js", "vendor"]) await cp(join(root, "src", f), join(out, "assets", f), { recursive: true });
  // For the editor: enough about every venue to list it and compare it.
  await writeFile(join(out, "assets/site-data.json"), JSON.stringify({ site, venues: venues.map((v) => ({ slug: v.slug, facts: v.facts, words: wordsIn(v, site) })) }));
  await writeFile(join(out, "assets/search.json"), JSON.stringify(searchIndex(venues)));
  // Without this, Pages would skip any file starting with an underscore.
  await writeFile(join(out, ".nojekyll"), "");
  return { venues: venues.length, base };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build().then((r) => console.log(`Built ${r.venues} venues for ${r.base}`), (e) => { console.error(e.message); process.exit(1); });
}
