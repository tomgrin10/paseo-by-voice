import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, ".."), read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const pack = JSON.parse(read("package.json")) as { files: string[]; dependencies?: object };
const shipped = pack.files.flatMap(f => f.endsWith("/") ? (readdirSync(join(ROOT, f), { recursive: true }) as string[]).map(n => f + n) : [f]).filter(f => /\.(?:tsx?|mjs)$/.test(f));
const importsOf = (text: string) => [...text.matchAll(/(?:(?<![.\w])from\s*|\bimport\s*\(?\s*)"([^"]+)"/g)].map(m => m[1]!);
/** What Paseo has for a plugin. Anything else, a type too, can't be found once the plugin is installed. */
const THERE = [/^@getpaseo\/plugin(\/|$)/, /^node:/, /^react$/, /^react-native$/, /^@tanstack\/react-query$/, /^zod$/];

test("an installed plugin finds everything it imports", () => {
  assert.ok(shipped.length > 20); assert.equal(pack.dependencies, undefined, "nothing is installed with it");
  for (const f of shipped) for (const name of importsOf(read(f))) {
    if (name.startsWith(".")) assert.ok(["", ".ts", ".tsx"].some(end => shipped.includes(join(f, "..", name) + end)), `${f} imports ${name}, which isn't shipped`);
    else assert.ok(THERE.some(r => r.test(name)), `${f} imports ${name}, which Paseo doesn't have for plugins`);
  }
});
