// node tools/import-scene.js <file.json>: the same as Import in the editor, for files on disk.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "../src/build.js";
import { mergeVenue, readSceneFile } from "../src/import.js";
import { toMarkdown } from "../src/writing.js";

const read = (path) => readFile(path, "utf8").catch(() => null);
const site = JSON.parse(await readFile(join(ROOT, "site.json"), "utf8"));
const skeleton = toMarkdown(site.sections.map((s) => ({ ...s, text: "" })));
for (const incoming of readSceneFile(await readFile(process.argv[2], "utf8"))) {
  const dir = join(ROOT, "venues", incoming.slug), facts = await read(join(dir, "facts.json"));
  const v = mergeVenue(facts && { facts: JSON.parse(facts), notes: await read(join(dir, "notes.md")) }, incoming);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "facts.json"), `${JSON.stringify(v.facts, null, 2)}\n`);
  if (v.notes) await writeFile(join(dir, "notes.md"), v.notes);
  if ((await read(join(dir, "writing.md"))) === null) await writeFile(join(dir, "writing.md"), skeleton);
  console.log(incoming.slug);
}
