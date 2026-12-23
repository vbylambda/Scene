// The editor. Nothing here is public access: saving goes through GitHub, which
// only accepts a key made by someone who can write to the repository.
import { github, Conflict } from "./github.js";
import { mergeVenue, readSceneFile } from "./import.js";
import { aboutBody, esc, homeBody, venueBody } from "./render.js";
import { FACT_GROUPS, SCALES, TABLES, TYPES, filled, shownScore, slugify, typesOf, withTypesNow } from "./schema.js";
import { TOKEN, showOwner } from "./site.js";
import { countWords, layOut, toMarkdown } from "./writing.js";

const root = document.getElementById("editor"), { base, repo, branch } = document.body.dataset;
const params = new URLSearchParams(location.search);
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const html = (s) => { const t = document.createElement("template"); t.innerHTML = s.trim(); return t.content; };
const $ = (s, el = root) => el.querySelector(s), $$ = (s, el = root) => [...el.querySelectorAll(s)];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const top = (title, extra = "") => `<div class="wide top"><h1>${esc(title)}</h1>${extra}</div>`;
const SOON = "The public site catches up in a minute or two.";

let gh, data; // data: { site, venues } from the last time the site was published

/* -------------------------------------------------------------- signing in */

function signIn(message = "") {
  const [owner, name] = repo.split("/");
  const make = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: `${name} website`, description: "Lets me edit my website from the browser", target_name: owner, expires_in: "366", contents: "write" })}`;
  root.replaceChildren(html(`${top("Sign in to edit")}
<div class="wide signin">
<p>Only someone with write access to the site’s GitHub repository can change anything here. You need to do this once on each device.</p>
<ol class="steps">
<li><a href="${esc(make)}" target="_blank" rel="noopener">Make a key on GitHub</a>. Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <b>${esc(name)}</b>. Under <b>Permissions</b>, check that <b>Contents</b> is <b>Read and write</b>.</li>
<li>Press <b>Generate token</b>, copy the key, and paste it here.</li>
</ol>
<form><label>Key<input type="password" name="key" autocomplete="off" spellcheck="false" required placeholder="github_pat_…"></label>
<p class="bad" role="alert">${esc(message)}</p><button class="btn main">Sign in</button></form>
<p class="hint">The key is kept in this browser and sent only to GitHub. Treat it like a password, and don’t sign in on a shared computer.</p></div>`));
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = $("[name=key]").value.trim(), button = $("form button"), say = $("[role=alert]");
    button.disabled = true; say.textContent = "";
    try {
      await github({ repo, branch, token: key }).check();
      localStorage.setItem(TOKEN, key);
      location.reload();
    } catch (err) { say.textContent = err.message; button.disabled = false; }
  });
}

/* ------------------------------------------------- shared by all editors */

/** Autosaves a draft in this browser on every change, and saves for real on the button or Ctrl+S. */
function editor({ key, seen, draft, collect, save, body, extra = "", ready }) {
  root.replaceChildren(html(`<div class="savebar"><div class="wide"><button class="btn main" data-save>Save</button><span role="status" aria-live="polite"></span>${extra}</div></div>
${draft ? `<div class="wide"><p class="notice">You have changes here that were never saved. They have been put back. <button class="link" data-drop>Throw them away</button></p></div>` : ""}<div class="editing">${body}</div>`));
  const status = $("[role=status]"), button = $("[data-save]");
  let dirty = Boolean(draft), busy = false, edits = 0;
  const say = (text, bad) => { status.textContent = text; status.classList.toggle("bad", Boolean(bad)); };
  if (dirty) say("Not saved yet");
  const changed = () => {
    dirty = true; edits++;
    const kept = store(`draft:${key}`, { seen, value: collect() });
    if (!busy) say(kept ? "Not saved yet" : "Not saved yet, and this browser can’t keep a draft");
  };
  const grow = (el) => { if (!CSS.supports("field-sizing", "content")) { el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`; } };
  $$("textarea").forEach(grow);
  $(".editing").addEventListener("input", (e) => { if (e.target.matches("textarea")) grow(e.target); changed(); });
  const go = async () => {
    if (busy) return;
    busy = true; button.disabled = true; say("Saving…");
    const at = edits;
    try {
      const after = await save();
      if (edits === at) { dirty = false; store(`draft:${key}`, null); after(); return; }
      // Typing carried on during the save: reopen on the saved version with the newer text on top.
      store(`draft:${key}`, null); location.reload();
    } catch (e) {
      say(e.message, true);
      if (e instanceof Conflict) status.append(" Copy anything you need, then ", Object.assign(document.createElement("button"), { className: "link", textContent: "load the newer version", onclick: () => { store(`draft:${key}`, null); dirty = false; location.reload(); } }), ".");
    } finally { busy = false; button.disabled = false; }
  };
  button.addEventListener("click", go);
  $("[data-drop]")?.addEventListener("click", () => { store(`draft:${key}`, null); dirty = false; location.reload(); });
  onkeydown = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase(), t = e.target;
    if (k === "s") { e.preventDefault(); if (button.isConnected) go(); }
    const wrap = { b: ["**", "**"], i: ["*", "*"], k: ["[", "](https://)"] }[k];
    if (wrap && t.matches?.("textarea[data-md]")) {
      e.preventDefault();
      const [a, b] = wrap, s = t.selectionStart, mid = t.value.slice(s, t.selectionEnd);
      t.setRangeText(a + mid + b, s, t.selectionEnd, "end");
      t.setSelectionRange(s + a.length, s + a.length + mid.length);
      t.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
  };
  ready?.({ changed, grow, say, isDirty: () => dirty });
}
const MD_HINT = "Leave an empty line between paragraphs. Ctrl+B makes bold, Ctrl+I italic, Ctrl+K a link. Start a line with “- ” for a list.";

/** Swaps the editor for the finished page, so a save shows its result at once. */
function finished(body, again, message = "Saved.") {
  onkeydown = null;
  root.replaceChildren(html(`<div class="savebar"><div class="wide"><span role="status">${esc(message)} ${SOON}</span><a class="btn" href="${esc(again)}">Keep editing</a><a class="btn" href="${base}edit/">All pages</a></div></div>${body}`));
  showOwner(root);
  scrollTo(0, 0);
}

function confirmThen(title, text, action, run) {
  const d = html(`<dialog><h2>${esc(title)}</h2><p>${esc(text)}</p><p class="bad" role="alert"></p><div class="acts"><button class="btn main" data-yes>${esc(action)}</button><button class="btn" data-no>Cancel</button></div></dialog>`).firstChild;
  root.append(d); d.showModal();
  d.addEventListener("close", () => d.remove());
  $("[data-no]", d).onclick = () => d.close();
  $("[data-yes]", d).onclick = async (e) => {
    e.target.disabled = true;
    try { await run(); } catch (err) { $("[role=alert]", d).textContent = err.message; e.target.disabled = false; }
  };
}

/* ---------------------------------------------------------------- a venue */

const paths = (slug) => ({ facts: `venues/${slug}/facts.json`, writing: `venues/${slug}/writing.md`, notes: `venues/${slug}/notes.md` });
const parseFacts = (text, slug) => { try { return JSON.parse(text); } catch { throw new Error(`venues/${slug}/facts.json has a typing mistake in it, so it can’t be opened here. Fix it on GitHub first.`); } };

const control = (f, v) => {
  const id = `data-key="${f.key}"`, val = filled(v) ? v : "";
  if (f.type === "yesno") return `<select ${id}><option value=""></option><option value="yes"${v === true ? " selected" : ""}>Yes</option><option value="no"${v === false ? " selected" : ""}>No</option></select>`;
  if (f.type === "choice" && f.strict) return `<select ${id}><option value=""></option>${f.options.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  if (f.type === "choice") return `<input ${id} list="l-${f.key}" value="${esc(val)}"><datalist id="l-${f.key}">${f.options.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`;
  return `<input ${id} value="${esc(f.type === "list" ? (v ?? []).join(", ") : val)}"${f.type === "number" ? ' type="number" step="any" min="' + (f.hidden ? "-180" : "0") + '"' : ""}>`;
};
const splitList = (s) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];
const readControl = (f, el) => {
  const v = el.value.trim();
  if (v === "") return undefined;
  if (f.type === "yesno") return v === "yes";
  if (f.type === "number") return Number(v);
  return f.type === "list" ? splitList(v) : v;
};
const factField = (f, v) => `<div class="stack" style="gap:6px"><label>${f.label}${f.money ? ", £" : ""}${f.type === "list" ? " (commas between)" : ""}${control(f, v)}</label>${f.type === "list" && f.options ? `<div class="toggles" data-for="${f.key}">${f.options.map((o) => `<button type="button" aria-pressed="${(v ?? []).includes(o)}">${esc(o)}</button>`).join("")}</div>` : ""}</div>`;
const line = (t, r = {}) => `<div class="line">${TABLES[t].cols.map((c) => `<label class="${c.type === "number" || c.key === "date" ? "thin" : c.key === "url" || c.key === "title" ? "fat" : ""}">${c.label}${control(c, r[c.key]).replace("data-key", c.key === "date" ? 'placeholder="1998-06" data-key' : "data-key")}</label>`).join("")}<button type="button" class="btn small" data-remove>Remove</button></div>`;
const section = (s) => `<section id="s-${esc(encodeURIComponent(s.heading))}" data-prompt="${esc(s.prompt)}" data-heading="${esc(s.heading)}">
<div class="sec-head">${s.extra ? `<label style="flex:1">Heading<input data-title value="${esc(s.heading)}"></label>` : `<h2>${esc(s.heading || "Before the first heading")}</h2>`}<small></small></div>
<textarea data-md aria-label="${esc(s.heading || "Opening text")}" placeholder="${esc(s.prompt || "Write here")}">${esc(s.text)}</textarea></section>`;

const readSections = () => $$(".writing section").map((el) => ({ heading: $("[data-title]", el)?.value.replace(/^#+\s*/, "").trim() ?? el.dataset.heading, prompt: el.dataset.prompt, text: $("textarea", el).value, extra: Boolean($("[data-title]", el)) }));
const addSection = (b, grow) => { const el = html(section({ heading: "", prompt: "", text: "", extra: true })).firstChild; b.parentElement.before(el); grow($("textarea", el)); $("input", el).focus(); };
const ADD_SECTION = '<p style="margin-top:32px"><button type="button" class="btn" data-section>Add a section of your own</button></p>';
const countIn = (el) => { const n = countWords($("textarea", el).value); $("small", el).textContent = n ? plural(n, "word") : ""; };

const KNOWN = ["name", "type", "other_types", "summary", "updated", "checked", ...FACT_GROUPS.flatMap((g) => g.fields.map((f) => f.key)), "scales", ...Object.keys(TABLES), "photos"];
const inOrder = (o) => Object.fromEntries([...KNOWN, ...Object.keys(o).filter((k) => !KNOWN.includes(k))].filter((k) => filled(o[k])).map((k) => [k, o[k]]));

async function shrink(file) {
  // Redrawing the picture also drops its hidden data, such as where it was taken.
  const img = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} can’t be opened as a picture. Use a JPG, PNG or WebP.`); });
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

async function editVenue(slug) {
  const p = paths(slug), snap = await gh.snapshot();
  if (!snap.files.has(p.facts)) { root.replaceChildren(html(`${top("No such venue")}<p class="wide lede">It may have been deleted. <a href="${base}edit/">See all pages</a>.</p>`)); return; }
  const seen = Object.fromEntries(Object.values(p).map((f) => [f, snap.files.get(f) ?? null]));
  const [factsText, writing, notes] = await Promise.all(Object.values(seen).map(gh.readBlob));
  const was = parseFacts(factsText, slug), saved = load(`draft:${slug}`);
  // A draft keeps the versions it was based on, so saving it can't wipe out something newer.
  const value = saved?.value ?? { facts: was, sections: layOut(writing, data.site.sections), notes }, based = saved?.seen ?? seen;
  const fresh = new Map(), oldPhotos = (was.photos ?? []).map((x) => x.file);
  let photos = (value.facts.photos ?? []).filter((x) => snap.files.has(`venues/${slug}/${x.file}`)).map((x) => ({ ...x }));
  const f = withTypesNow(value.facts);
  const srcs = new Map();

  const collect = () => {
    const facts = { ...f, name: $("[data-name]").value.trim(), type: $("[data-type]").value, other_types: $$("[data-types] [aria-pressed=true]:not([hidden])").map((b) => b.textContent), summary: $("[data-summary]").value.trim() };
    for (const field of FACT_GROUPS.flatMap((g) => g.fields)) facts[field.key] = readControl(field, $(`.panel [data-key="${field.key}"]`));
    facts.scales = Object.fromEntries($$(".pick").map((el) => [el.dataset.scale, Number($("[aria-pressed=true]", el)?.dataset.score)]).filter(([, n]) => n));
    if (!Object.keys(facts.scales).length) delete facts.scales;
    for (const t of Object.keys(TABLES)) facts[t] = $$(`[data-table=${t}] .line`).map((el) => Object.fromEntries(TABLES[t].cols.map((c) => [c.key, readControl(c, $(`[data-key="${c.key}"]`, el))]).filter(([, v]) => filled(v)))).filter((r) => Object.keys(r).length);
    facts.photos = photos.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => filled(v))));
    const sections = readSections();
    return { facts: inOrder(facts), sections, notes: $("[data-notes]").value };
  };

  const save = async () => {
    const v = collect();
    if (!v.facts.name) throw new Error("The venue needs a name.");
    if (v.sections.some((s) => s.extra && !s.heading && s.text.trim())) throw new Error("One of the sections you added needs a heading.");
    const text = toMarkdown(v.sections), files = {};
    if (text !== writing) { files[p.writing] = text; if (text.replace(/<!--[\s\S]*?-->/g, "") !== writing.replace(/<!--[\s\S]*?-->/g, "")) v.facts.updated = new Date().toISOString().slice(0, 19); }
    const factsOut = `${JSON.stringify(inOrder(v.facts), null, 2)}\n`;
    if (factsOut !== factsText) files[p.facts] = factsOut;
    if (v.notes.trim() !== notes.trim()) files[p.notes] = v.notes.trim() ? `${v.notes.trim()}\n` : null;
    for (const [file, url] of fresh) if (photos.some((x) => x.file === file)) files[`venues/${slug}/${file}`] = { base64: url.split(",")[1] };
    for (const file of oldPhotos) if (!photos.some((x) => x.file === file)) files[`venues/${slug}/${file}`] = null;
    if (Object.keys(files).length) await gh.save(files, `Edit ${v.facts.name}`, based);
    fresh.clear();
    const now = { slug, facts: v.facts, writing: text }, venues = [...data.venues.filter((o) => o.slug !== slug), now];
    return () => finished(venueBody({ v: now, venues, site: data.site, base, photoUrl: (file) => srcs.get(file) ?? `${base}venues/${slug}/${encodeURIComponent(file)}` }), `${base}edit/?venue=${slug}`);
  };

  const body = `<div class="stock stock-${TYPES[f.type]}"><div class="wide" style="padding-top:20px">
<label class="kind">Main category<select data-type>${Object.keys(TYPES).map((t) => `<option${t === f.type ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
<div class="also" role="group" aria-label="Also in">Also in<div class="toggles" data-types>${Object.keys(TYPES).map((t) => `<button type="button" aria-pressed="${t !== f.type && typesOf(f).includes(t)}"${t === f.type ? " hidden" : ""}>${esc(t)}</button>`).join("")}</div></div>
<input class="name" data-name aria-label="Name" value="${esc(f.name)}">
<label>In one line<textarea class="sum" data-summary rows="1" placeholder="Sum it up in a sentence">${esc(f.summary)}</textarea></label></div></div>
<div class="columns"><div class="writing"><p class="hint">Write as much or as little as you like. Sections you leave empty don’t appear on the public page. ${MD_HINT}</p>${value.sections.map(section).join("")}${ADD_SECTION}</div>
<div class="panel"><p class="hint">Leave anything you don’t know blank.</p>
${FACT_GROUPS.map((g, i) => `<details${i < 2 ? " open" : ""}><summary>${g.title}</summary><div class="stack">${g.fields.map((x) => factField(x, f[x.key])).join("")}</div></details>`).join("")}
<details${f.scales ? " open" : ""}><summary>What it’s like, 1 to 5</summary><div class="stack">${SCALES.map((s) => `<div><b>${s.label}</b><div class="pick" data-scale="${s.key}" role="group" aria-label="${s.label}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-score="${shownScore(s, n)}" aria-pressed="${f.scales?.[s.key] === shownScore(s, n)}">${n}</button>`).join("")}</div><span class="ends"><span>${s.low}</span><span>${s.high}</span></span></div>`).join("")}</div></details></div></div>
<section class="wide"><h2>Photos</h2><p class="hint">The first one goes across the top of the page. Large photos are made smaller, and location data is removed.</p><div class="pics"></div><label class="btn" style="display:inline-flex">Add photos<input type="file" accept="image/*" multiple hidden data-photos></label></section>
${Object.entries(TABLES).map(([t, d]) => `<section class="wide" data-table="${t}"><h2>${d.title}</h2>${t === "history" ? '<p class="hint">Dates can be a year, a month or a day: 1998, 1998-06 or 1998-06-20.</p>' : ""}<div class="lines">${(f[t] ?? []).map((r) => line(t, r)).join("")}</div><button type="button" class="btn small" data-add>${d.add}</button></section>`).join("")}
<section class="wide"><h2>Notes</h2><p class="hint">Not shown on the site, but anyone can read them in the public GitHub repository. ${notes ? "These came with the facts and may help while you write." : ""}</p><textarea data-notes aria-label="Notes">${esc(value.notes)}</textarea></section>
<section class="wide"><button type="button" class="btn" data-delete>Delete this venue</button></section>`;

  editor({ key: slug, seen: based, draft: saved, collect, save, body, extra: `<a class="btn" href="${base}venues/${slug}/">View page</a>`, ready({ changed, grow, say, isDirty }) {
    $$(".writing section").forEach(countIn);
    const drawPhotos = () => {
      $(".pics").replaceChildren(...photos.map((x, i) => {
        const el = html(`<div class="stack"><img alt=""><label>Caption<input data-cap value="${esc(x.caption)}"></label><label>Credit<input data-credit value="${esc(x.credit)}"></label><div class="acts">${i ? '<button type="button" class="btn small" data-first>Put first</button>' : ""}<button type="button" class="btn small" data-off>Remove</button></div></div>`).firstChild;
        const img = $("img", el);
        if (srcs.has(x.file)) img.src = srcs.get(x.file);
        else { img.onerror = () => { img.onerror = null; img.src = `https://raw.githubusercontent.com/${repo}/${branch}/venues/${slug}/${encodeURIComponent(x.file)}`; }; img.src = `${base}venues/${slug}/${encodeURIComponent(x.file)}`; }
        $("[data-cap]", el).oninput = (e) => { x.caption = e.target.value; }; $("[data-credit]", el).oninput = (e) => { x.credit = e.target.value; };
        if (i) $("[data-first]", el).onclick = () => { photos = [x, ...photos.filter((o) => o !== x)]; drawPhotos(); changed(); };
        $("[data-off]", el).onclick = () => { photos = photos.filter((o) => o !== x); drawPhotos(); changed(); };
        return el;
      }));
    };
    drawPhotos();
    $("[data-photos]").addEventListener("change", async (e) => {
      const picked = [...e.target.files]; e.target.value = "";
      try {
        for (const file of picked) {
          const url = await shrink(file), stem = slugify(file.name.replace(/\.\w+$/, "")) || "photo";
          let name = `${stem}.jpg`;
          for (let i = 2; photos.some((x) => x.file === name) || oldPhotos.includes(name); i++) name = `${stem}-${i}.jpg`;
          fresh.set(name, url); srcs.set(name, url); photos.push({ file: name }); drawPhotos(); changed();
        }
        say("Photos added. Press Save to keep them");
      } catch (err) { say(err.message, true); }
    });
    // Text survives a closed tab as a draft; photos are too big to, so warn about those.
    onbeforeunload = (e) => { if (isDirty() && fresh.size) e.preventDefault(); };
    const box = $(".editing");
    box.addEventListener("input", (e) => {
      const sec = e.target.closest(".writing section"); if (sec) countIn(sec);
      if (e.target.matches("[data-type]")) { $(".editing > .stock").className = `stock stock-${TYPES[e.target.value]}`; $$("[data-types] button").forEach((b) => { b.hidden = b.textContent === e.target.value; }); }
      const t = $(`.toggles[data-for="${e.target.dataset.key}"]`); if (t) { const on = splitList(e.target.value); $$("button", t).forEach((b) => b.setAttribute("aria-pressed", on.includes(b.textContent))); }
    });
    box.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.closest("[data-types]")) { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); changed(); }
      else if (b.closest(".toggles")) {
        const input = $(`.panel [data-key="${b.closest(".toggles").dataset.for}"]`), on = splitList(input.value), x = b.textContent;
        input.value = (on.includes(x) ? on.filter((o) => o !== x) : [...on, x]).join(", ");
        input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      } else if (b.closest(".pick")) {
        const on = b.getAttribute("aria-pressed") === "true"; $$("button", b.parentElement).forEach((o) => o.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", String(!on)); changed();
      } else if ("add" in b.dataset) { const sec = b.closest("[data-table]"); $(".lines", sec).append(html(line(sec.dataset.table))); $(".line:last-child input", sec).focus(); }
      else if ("remove" in b.dataset) { b.closest(".line").remove(); changed(); }
      else if ("section" in b.dataset) addSection(b, grow);
      else if ("delete" in b.dataset) confirmThen(`Delete ${was.name}?`, "Its page, writing, facts and photos leave the site. You could still get them back from the repository’s history on GitHub.", "Delete", async () => {
        const now = await gh.snapshot();
        await gh.save(Object.fromEntries([...now.files.keys()].filter((x) => x.startsWith(`venues/${slug}/`)).map((x) => [x, null])), `Delete ${was.name}`, seen);
        store(`draft:${slug}`, null); fresh.clear(); finished(top("Deleted"), `${base}edit/`, `${was.name} is deleted.`);
      });
    });
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target) { target.scrollIntoView(); $("textarea", target).focus({ preventScroll: true }); }
  } });
}

function addVenue() {
  root.replaceChildren(html(`${top("Add a venue")}<div class="wide signin"><form><label>Name<input name="name" required autocomplete="off"></label><label>Main category<select name="type">${Object.keys(TYPES).map((t) => `<option>${esc(t)}</option>`).join("")}</select></label><p class="bad" role="alert"></p><button class="btn main">Create and start writing</button></form></div>`));
  $("[name=name]").focus();
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("[name=name]").value.trim(), slug = slugify(name), say = $("[role=alert]"), button = $("form button");
    say.textContent = "";
    if (!slug) { say.textContent = "The name needs at least one letter or number."; return; }
    button.disabled = true;
    try {
      const p = paths(slug);
      if ((await gh.snapshot()).files.has(p.facts)) { say.replaceChildren(html(`There is already a page at that address: <a href="${base}edit/?venue=${slug}">open it</a>. For a different place, add the area to the name.`)); button.disabled = false; return; }
      await gh.save({ [p.facts]: `${JSON.stringify({ name, type: $("[name=type]").value }, null, 2)}\n`, [p.writing]: toMarkdown(data.site.sections.map((s) => ({ ...s, text: "" }))) }, `Add ${name}`, { [p.facts]: null });
      location.href = `${base}edit/?venue=${slug}`;
    } catch (err) { say.textContent = err.message; button.disabled = false; }
  });
}

/* --------------------------------------------------------- home and about */

async function editPage(name) {
  const path = `pages/${name}.md`, snap = await gh.snapshot(), home = name === "home";
  const seen = { [path]: snap.files.get(path) ?? null, ...(home ? { "site.json": snap.files.get("site.json") } : {}) };
  const text = await gh.readBlob(seen[path]), siteText = home ? await gh.readBlob(seen["site.json"]) : "", saved = load(`draft:page-${name}`);
  const now = home ? JSON.parse(siteText) : data.site, v = saved?.value ?? { text: home ? text.replace(/<!--[\s\S]*?-->/g, "").trim() : text, title: now.title, tagline: now.tagline };
  const collect = () => ({ text: home ? $("[data-md]").value : toMarkdown(readSections()), title: $("[data-title]")?.value.trim(), tagline: $("[data-tag]")?.value.trim() });
  editor({
    key: `page-${name}`, seen: saved?.seen ?? seen, draft: saved, collect,
    body: home ? `${top("Home page")}<div class="wide stack prose-edit" style="max-width:54rem;margin-left:max(0px,calc((100% - var(--max) - 2 * var(--edge)) / 2))"><label>Site name<input data-title value="${esc(v.title)}"></label><label>Headline<input data-tag value="${esc(v.tagline)}"></label><label>Introduction<textarea data-md placeholder="What this site is, who it is for, and where to start.">${esc(v.text)}</textarea></label><p class="hint">${MD_HINT} For a heading, start a line with “## ”.</p></div>` : `${top("About page")}<div class="wide"><div class="writing"><p class="hint">Sections you leave empty don’t appear on the public page. ${MD_HINT}</p>${layOut(v.text, data.site.about ?? []).map(section).join("")}${ADD_SECTION}</div></div>`,
    ready({ grow }) {
      if (home) return;
      const box = $(".editing");
      $$(".writing section").forEach(countIn);
      box.addEventListener("input", (e) => { const sec = e.target.closest(".writing section"); if (sec) countIn(sec); });
      box.addEventListener("click", (e) => { const b = e.target.closest("[data-section]"); if (b) addSection(b, grow); });
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    },
    async save() {
      const c = collect(), files = { [path]: `${c.text.trim()}\n` };
      if (!home && readSections().some((s) => s.extra && !s.heading && s.text.trim())) throw new Error("One of the sections you added needs a heading.");
      if (home) {
        if (!c.title || !c.tagline) throw new Error("The site needs a name and a headline.");
        if (c.title !== now.title || c.tagline !== now.tagline) files["site.json"] = `${JSON.stringify({ ...now, title: c.title, tagline: c.tagline }, null, 2)}\n`;
      }
      await gh.save(files, `Edit the ${name} page`, saved?.seen ?? seen);
      const site = { ...data.site, title: c.title ?? data.site.title, tagline: c.tagline ?? data.site.tagline };
      return () => finished((home ? homeBody : aboutBody)({ ...data, site, base, text: c.text }), `${base}edit/?page=${name}`);
    },
  });
}

/* ------------------------------------------------ bringing in Scene's file */

function importFile() {
  root.replaceChildren(html(`${top("Bring in venues from the Scene app")}<div class="wide signin"><p>In the Scene app, open Settings, then Backup, and press JSON. Choose that file here. It only fills in blanks, so nothing already on the site changes.</p>
<label class="btn main">Choose the file<input type="file" accept=".json" hidden></label><p class="bad" role="alert"></p><div class="result stack"></div></div>`));
  $("input").addEventListener("change", async (e) => {
    const file = e.target.files[0], say = $("[role=alert]"), out = $(".result"); e.target.value = "";
    say.textContent = ""; out.replaceChildren();
    if (!file) return;
    try {
      const found = readSceneFile(await file.text()).filter((v) => v.slug), snap = await gh.snapshot(), files = {}, seen = {}, lines = [], skeleton = toMarkdown(data.site.sections.map((s) => ({ ...s, text: "" })));
      await Promise.all(found.map(async (v) => {
        const p = paths(v.slug), old = snap.files.has(p.facts), [facts, notes] = await Promise.all([gh.readBlob(snap.files.get(p.facts)), gh.readBlob(snap.files.get(p.notes))]);
        const next = mergeVenue(old ? { facts: parseFacts(facts, v.slug), notes } : null, v), text = `${JSON.stringify(inOrder(next.facts), null, 2)}\n`;
        const same = old && JSON.stringify(inOrder(parseFacts(facts, v.slug))) === JSON.stringify(inOrder(next.facts)), before = Object.keys(files).length;
        if (!same) files[p.facts] = text;
        if (next.notes && next.notes !== notes) files[p.notes] = next.notes;
        if (!snap.files.has(p.writing)) files[p.writing] = skeleton;
        for (const x of Object.values(p)) seen[x] = snap.files.get(x) ?? null;
        lines.push([v.facts.name, !old ? "new" : Object.keys(files).length > before ? "blanks filled in" : "nothing to add"]);
      }));
      lines.sort((a, b) => a[0].localeCompare(b[0]));
      out.replaceChildren(html(`<div class="stack"><h2>${plural(lines.length, "venue")} in this file</h2><ul>${lines.map(([n, w]) => `<li>${esc(n)}: ${w}</li>`).join("")}</ul><p>Your notes from the app come too. The site doesn’t show them, but the GitHub repository is public, so anyone could read them there. Ratings, crews, collections and photos stay in the app.</p><div><button class="btn main"${Object.keys(files).length ? "" : " disabled"}>Bring them in</button></div></div>`));
      $("button", out).onclick = async (ev) => {
        ev.target.disabled = true; ev.target.textContent = "Saving…";
        try { await gh.save(files, `Bring in ${plural(lines.length, "venue")} from the Scene app`, seen); finished(top("Done"), `${base}edit/`, "The venues are in."); }
        catch (err) { say.textContent = err.message; ev.target.disabled = false; ev.target.textContent = "Bring them in"; }
      };
    } catch (err) { say.textContent = err.message; }
  });
}

/* ------------------------------------------------------------ all pages */

async function hub() {
  const { files } = await gh.snapshot(), known = new Map(data.venues.map((v) => [v.slug, v]));
  const all = [...files.keys()].map((x) => /^venues\/([^/]+)\/facts\.json$/.exec(x)?.[1]).filter(Boolean)
    .map((slug) => ({ slug, name: known.get(slug)?.facts.name ?? slug.replace(/-/g, " "), words: known.get(slug)?.words ?? 0, draft: Boolean(load(`draft:${slug}`)) }))
    .sort((a, b) => a.name.replace(/^the /i, "").localeCompare(b.name.replace(/^the /i, ""), "en-GB"));
  const written = all.filter((v) => v.words).length;
  root.replaceChildren(html(`${top("Edit")}<div class="wide acts"><a class="btn main" href="?new">Add a venue</a><a class="btn" href="?page=home">Home page</a><a class="btn" href="?page=about">About page</a><a class="btn" href="?import">Bring in from the Scene app</a><button class="btn" data-out>Sign out</button></div>
<section class="wide"><h2>Venues</h2><p class="hint">${written} of ${all.length} have some writing.</p><ul class="areas">${all.map((v) => `<li><a href="?venue=${v.slug}">${esc(v.name)}</a><span>${v.draft ? "unsaved draft" : v.words ? plural(v.words, "word") : ""}</span></li>`).join("")}</ul></section>`));
  $("[data-out]").onclick = () => { localStorage.removeItem(TOKEN); location.href = base; };
}

async function start() {
  let token = null;
  try { token = localStorage.getItem(TOKEN); } catch { /* storage switched off */ }
  if (!token) { signIn(); return; }
  gh = github({ repo, branch, token });
  try {
    data = await (await fetch(`${base}assets/site-data.json`, { cache: "no-cache" })).json();
    if (params.has("venue")) await editVenue(slugify(params.get("venue")));
    else if (["home", "about"].includes(params.get("page"))) await editPage(params.get("page"));
    else if (params.has("new")) addVenue();
    else if (params.has("import")) importFile();
    else await hub();
  } catch (e) {
    if (e.status === 401) { localStorage.removeItem(TOKEN); signIn(e.message); return; }
    root.replaceChildren(html(`${top("Something went wrong")}<p class="wide lede bad">${esc(e.message)}</p><p class="wide" style="margin-top:20px"><button class="btn">Try again</button></p>`));
    $("button").onclick = () => location.reload();
  }
}
start();
