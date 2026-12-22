import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const AUTHKIT = [
  process.env.AUTHKIT,
  join(ROOT, ".deps/authkit"),
  resolve(ROOT, "../authkit"),
  resolve(ROOT, "../authfly-authkit"),
].find((p): p is string => Boolean(p && existsSync(join(p, "packages/ui/htmltemplate/go.mod"))));

const goAvailable = spawnSync("go", ["version"], { stdio: "ignore" }).status === 0;

function normalizeHtml(html: string): string {
  // Normalise attribute order & name case, class token order, boolean attrs, whitespace (same rules as authkit/tools/parity.py)
  const tokens: string[] = [];
  const re = /(<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*?)?\s*\/?>)|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[2] !== undefined) {
      const t = m[2].replace(/\s+/g, " ").trim();
      if (t) tokens.push(t);
      continue;
    }
    const raw = m[1];
    if (raw.startsWith("</")) {
      tokens.push("</" + raw.slice(2, -1).trim().toLowerCase() + ">");
      continue;
    }
    const inner = raw.replace(/^</, "").replace(/\/?>$/, "").trim();
    const sp = inner.search(/\s/);
    const tag = (sp === -1 ? inner : inner.slice(0, sp)).toLowerCase();
    const attrStr = sp === -1 ? "" : inner.slice(sp + 1);
    const attrs: string[] = [];
    const are = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
    let am: RegExpExecArray | null;
    while ((am = are.exec(attrStr)) !== null) {
      const k = am[1].toLowerCase();
      let v = am[2] ?? am[3] ?? am[4] ?? "";
      if (k === "class") v = v.split(/\s+/).filter(Boolean).sort().join(" ");
      if (v === k) v = "";
      attrs.push(k + '="' + v + '"');
    }
    attrs.sort();
    tokens.push(attrs.length ? "<" + tag + " " + attrs.join(" ") + ">" : "<" + tag + ">");
  }
  return tokens.join("\n");
}

describe.skipIf(!AUTHKIT || !goAvailable)("htmltemplate parity with React", () => {
  const authkit = resolve(AUTHKIT!);
  const htPkg = join(authkit, "packages/ui/htmltemplate");
  const reactPkg = join(authkit, "packages/ui/react");
  const statesPath = join(reactPkg, "tests/states.json");
  const states: Array<{ name: string; widget: string }> = JSON.parse(readFileSync(statesPath, "utf8"));

  const outDir = mkdtempSync(join(tmpdir(), "authfly-ht-parity-"));
  const reactOut = join(outDir, "react");
  const htOut = join(outDir, "htmltemplate");

  test("go vet and go test pass on packages/ui/htmltemplate", () => {
    execFileSync("go", ["vet", "./..."], { cwd: htPkg, stdio: "inherit" });
    execFileSync("go", ["test", "./..."], { cwd: htPkg, stdio: "inherit" });
  }, 30_000);

  test("all 20 widget states match React output (DOM + classes + ARIA)", () => {
    try {
      if (!existsSync(join(reactPkg, "node_modules"))) {
        execFileSync("bun", ["install", "--frozen-lockfile"], { cwd: reactPkg, stdio: "inherit" });
      }
      execFileSync("bun", ["tests/render.tsx", reactOut], { cwd: reactPkg, stdio: "inherit" });
      execFileSync("go", ["run", "./tools/render", statesPath, htOut], { cwd: htPkg, stdio: "inherit" });

      for (const s of states) {
        const reactHtml = normalizeHtml(readFileSync(join(reactOut, s.name + ".html"), "utf8"));
        const htHtml = normalizeHtml(readFileSync(join(htOut, s.name + ".html"), "utf8"));
        expect(htHtml, "state " + s.name + " (" + s.widget + ")").toBe(reactHtml);
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 30_000);
});
