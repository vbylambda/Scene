// Reads and saves the site's files through GitHub's API. Every save is one
// commit, so everything can be got back from the repo's history.
export class Conflict extends Error {}

export function github({ repo, branch, token, fetch: get = (...a) => fetch(...a) }) {
  async function call(method, path, body) {
    let res;
    try {
      res = await get(`https://api.github.com/repos/${repo}${path}`, {
        method, cache: "no-store", body: body && JSON.stringify(body),
        headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", authorization: `Bearer ${token}` },
      });
    } catch { throw new Error("Couldn’t reach GitHub. Check your connection and try again."); }
    if (res.ok) return res.status === 204 ? null : res.json();
    const said = (await res.json().catch(() => ({}))).message ?? "";
    const why = res.status === 401 ? "GitHub didn’t accept the key. It may have expired. Make a new one and sign in again."
      : res.status === 403 && /rate limit/i.test(said) ? "GitHub is asking for a pause. Try again in a few minutes."
      : res.status === 403 || res.status === 404 ? `The key can’t do this in ${repo}. It needs “Contents: Read and write” for that repository.`
      : `GitHub said: ${said || res.status}`;
    throw Object.assign(new Error(why), { status: res.status });
  }

  /** Every file on the branch right now: { commit, files: Map(path -> sha) } */
  async function snapshot(at) {
    const commit = at ?? (await call("GET", `/git/ref/heads/${branch}`)).object.sha;
    const tree = await call("GET", `/git/trees/${commit}?recursive=1`);
    return { commit, files: new Map(tree.tree.filter((t) => t.type === "blob").map((t) => [t.path, t.sha])) };
  }
  async function readBlob(sha) {
    if (!sha) return "";
    const { content } = await call("GET", `/git/blobs/${sha}`);
    return new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  }

  /**
   * files: { path: text | { base64 } | null to delete }
   * seen: { path: sha it had when opened, or null }. If one has changed since, nothing is saved.
   */
  async function save(files, message, seen = {}) {
    const blobs = {};
    for (const [path, v] of Object.entries(files)) if (v?.base64) blobs[path] = (await call("POST", "/git/blobs", { content: v.base64, encoding: "base64" })).sha;
    for (let attempt = 1; ; attempt++) {
      const now = await snapshot();
      for (const [path, sha] of Object.entries(seen)) if ((now.files.get(path) ?? null) !== (sha ?? null)) throw new Conflict("This page was changed somewhere else after you opened it, so nothing was saved.");
      const tree = Object.entries(files).filter(([path, v]) => v !== null || now.files.has(path))
        .map(([path, v]) => ({ path, mode: "100644", type: "blob", ...(v === null ? { sha: null } : blobs[path] ? { sha: blobs[path] } : { content: v }) }));
      const { sha } = await call("POST", "/git/trees", { base_tree: now.commit, tree });
      const commit = await call("POST", "/git/commits", { message, tree: sha, parents: [now.commit] });
      try { await call("PATCH", `/git/refs/heads/${branch}`, { sha: commit.sha }); } catch (e) {
        // Something else was saved in between: start again from the new state.
        if (e.status === 422 && attempt < 4) continue;
        throw e;
      }
      return snapshot(commit.sha);
    }
  }
  /** Writes a loose, unused blob: the only way to learn that a key can save before it matters. */
  const check = () => call("POST", "/git/blobs", { content: "ok", encoding: "utf-8" });
  return { snapshot, readBlob, save, check };
}
