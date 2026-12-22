// Just enough of GitHub's API, in memory, to test saving.
import { createHash } from "node:crypto";
const sha = (x) => createHash("sha1").update(x).digest("hex");

export function fakeGithub(files, { key = "good" } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map(), log = [];
  const blob = (buf) => { const id = sha(Buffer.concat([Buffer.from("blob"), buf])); blobs.set(id, buf); return id; };
  const tree = (m) => { const id = sha(JSON.stringify([...m].sort())); trees.set(id, m); return id; };
  const commit = (t, parents, message) => { const id = sha(`${t}${parents}${message}${commits.size}`); commits.set(id, { tree: t, parents, message }); return id; };
  let head = commit(tree(new Map(Object.entries(files).map(([p, v]) => [p, blob(Buffer.from(v))]))), [], "start");
  const state = {
    log, commits,
    files: () => Object.fromEntries([...trees.get(commits.get(head).tree)].map(([p, id]) => [p, blobs.get(id)])),
    text: (p) => state.files()[p]?.toString(),
    /** Someone else saves a file. */
    elsewhere(path, text) { const m = new Map(trees.get(commits.get(head).tree)); m.set(path, blob(Buffer.from(text))); head = commit(tree(m), [head], "elsewhere"); },
    beforeRef: null,
    handle(method, url, body, auth) {
      const path = new URL(url).pathname.replace(/^\/repos\/[^/]+\/[^/]+/, "");
      log.push(`${method} ${path}`);
      if (auth !== `Bearer ${key}`) return [401, { message: "Bad credentials" }];
      if (method === "GET" && path.startsWith("/git/ref/heads/")) return [200, { object: { sha: head } }];
      if (method === "GET" && path.startsWith("/git/trees/")) return [200, { tree: [...trees.get(commits.get(path.split("/").pop()).tree)].map(([p, id]) => ({ path: p, type: "blob", sha: id })) }];
      if (method === "GET" && path.startsWith("/git/blobs/")) return [200, { content: blobs.get(path.split("/").pop()).toString("base64").replace(/.{60}/g, "$&\n") }];
      if (path === "/git/blobs") return [201, { sha: blob(Buffer.from(body.content, body.encoding)) }];
      if (path === "/git/trees") {
        const m = new Map(trees.get(commits.get(body.base_tree).tree));
        for (const t of body.tree) { if (t.sha === null) { if (!m.delete(t.path)) return [422, { message: "GitRPC::BadObjectState" }]; } else m.set(t.path, t.sha ?? blob(Buffer.from(t.content))); }
        return [201, { sha: tree(m) }];
      }
      if (path === "/git/commits") return [201, { sha: commit(body.tree, body.parents, body.message) }];
      if (method === "PATCH") {
        state.beforeRef?.();
        if (commits.get(body.sha).parents[0] !== head) return [422, { message: "Update is not a fast forward" }];
        head = body.sha; return [200, {}];
      }
      return [404, { message: "Not Found" }];
    },
    fetch: async (url, o) => { const [status, out] = state.handle(o.method, url, o.body && JSON.parse(o.body), o.headers.authorization); return new Response(JSON.stringify(out), { status }); },
  };
  return state;
}
