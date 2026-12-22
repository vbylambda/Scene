// A venue's writing.md is plain Markdown: a "## Heading" for each section.
// Sections nobody has written yet stay in the file with their prompt as a
// comment, so the skeleton is there when editing on GitHub too.

const COMMENT = /<!--[\s\S]*?-->/g;

/** Every section in the file, in order: [{ heading, text }]. Text above the first heading has heading "". */
export function parseWriting(md = "") {
  const out = [{ heading: "", lines: [] }];
  let fence = false;
  for (const line of md.replace(/\r\n?/g, "\n").replace(COMMENT, "").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && /^##\s+(.+?)\s*#*$/.exec(line);
    if (h) out.push({ heading: h[1], lines: [] });
    else out.at(-1).lines.push(line);
  }
  return out.map((s) => ({ heading: s.heading, text: s.lines.join("\n").trim() })).filter((s) => s.heading || s.text);
}

/** The file's sections laid over the site's own list: the standard ones first in their order, then any extra ones. */
export function layOut(md, standard) {
  const rest = parseWriting(md);
  const out = standard.map(({ heading, prompt }) => {
    const i = rest.findIndex((s) => s.heading.toLowerCase() === heading.toLowerCase());
    return { heading, prompt, text: i < 0 ? "" : rest.splice(i, 1)[0].text };
  });
  const top = rest.findIndex((s) => !s.heading);
  if (top >= 0) out.unshift({ ...rest.splice(top, 1)[0], prompt: "" });
  return [...out, ...rest.map((s) => ({ ...s, prompt: "", extra: true }))];
}

export function toMarkdown(sections) {
  return sections.filter((s) => s.text.trim() || s.prompt).map((s) => {
    const body = s.text.trim() || `<!-- ${s.prompt} -->`;
    return s.heading ? `## ${s.heading}\n\n${body}\n` : `${body}\n`;
  }).join("\n");
}

export const countWords = (text) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
