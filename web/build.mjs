// Puts the web app together in site/. Run: node web/build.mjs
// Engines are downloaded once into web/vendor/ and checked against the hashes below.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = dirname(fileURLToPath(import.meta.url)), root = join(web, ".."), vendor = join(web, "vendor"), site = join(root, "site");
const NEEDLE = "https://raw.githubusercontent.com/udgamlabs/shruti/93e843aeb032026fd3d3614c8624e64feb164dbf/examples/browser/needle/";
const SHRUTI = "https://huggingface.co/udgamlabs/shruti-telugu/resolve/a048972e06043f1f569c00e01f54481a88580436/";
const NPM = "https://registry.npmjs.org/@wllama/";
const FILES = [
  ["shruti/needle.js", NEEDLE + "needle.js", "sha256", "a675c66f506a1b6f922d852c0cc0b82a843ce9d0fab6a80a408106f516df126f"],
  ["shruti/needle.wasm", NEEDLE + "needle.wasm", "sha256", "a6f87da3e7a9e83c13982979f115cf0afa4b1a63641e58f31aa87dec8afd13d2"],
  ["shruti/shruti-telugu.cact", SHRUTI + "shruti-telugu.cact", "sha256", "197166720f32163bc2102ebf9dc0374d51ec9928175649071da92d943cca0d9e"],
  ["wllama.tgz", NPM + "wllama/-/wllama-4.1.0.tgz", "sha512", "xth8DsL5/pxqZXf48TiY7Y+kRz/mmpxe8DMwuxeid8Mbzj5NoymuLVk4NpAlHxg2R8eD3bcFJv/IIVqGlF8HxQ=="],
  ["compat.tgz", NPM + "wllama-compat/-/wllama-compat-4.1.0.tgz", "sha512", "GeFY0QcMf96UJowP1vXGGT5Les1ImEKfZLTvu8lqB5BXjckXxW1F4DmuG4iV7tERR+UZ257cHqCjnt13wvGIAw=="],
];
const hash = (kind, data) => createHash(kind).update(data).digest(kind === "sha512" ? "base64" : "hex");

mkdirSync(join(vendor, "shruti"), { recursive: true });
await Promise.all(FILES.map(async ([name, url, kind, want]) => {
  const path = join(vendor, name);
  if (!existsSync(path)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    writeFileSync(path, Buffer.from(await r.arrayBuffer()));
  }
  if (hash(kind, readFileSync(path)) !== want) { rmSync(path); throw new Error("Wrong hash: " + name); }
}));

rmSync(site, { recursive: true, force: true }); // made by this script only
mkdirSync(join(site, "vendor", "wllama"), { recursive: true });
const unpack = (tgz, file, to) => {
  execFileSync("tar", ["-xzf", tgz, "package/" + file], { cwd: vendor });
  cpSync(join(vendor, "package", file), join(site, "vendor", "wllama", to));
};
unpack("wllama.tgz", "esm/index.js", "index.js");
unpack("wllama.tgz", "esm/wasm/wllama.wasm", "wllama.wasm");
unpack("compat.tgz", "wasm/wllama.wasm", "wllama-compat.wasm"); // the build iPhone Safari needs
rmSync(join(vendor, "package"), { recursive: true });
cpSync(join(vendor, "shruti"), join(site, "vendor", "shruti"), { recursive: true });
for (const f of readdirSync(web)) if (f !== "vendor" && !f.endsWith(".mjs")) cpSync(join(web, f), join(site, f), { recursive: true });
for (const f of ["rules.js", "grammar.gbnf", "prompt_start.txt", "prompt_end.txt"]) cpSync(join(root, "brain", f), join(site, f));

// The page and the rules of the shortcut are never saved, so they are always the newest.
// The service worker saves the small files at once and the big engine files when they are first used.
const all = (dir) => readdirSync(dir).flatMap((f) => statSync(join(dir, f)).isDirectory() ? all(join(dir, f)) : [relative(site, join(dir, f)).replaceAll("\\", "/")]);
const small = all(site).filter((f) => !f.startsWith("vendor/") && !["sw.js", "shortcut.html", "prasamsa.txt"].includes(f)).sort();
const version = hash("sha256", small.map((f) => f + hash("sha256", readFileSync(join(site, f)))).join() + readFileSync(join(site, "sw.js"))).slice(0, 12);
const engines = hash("sha256", all(join(site, "vendor")).sort().map((f) => f + hash("sha256", readFileSync(join(site, f)))).join()).slice(0, 12);
const csp = readFileSync(join(site, "index.html"), "utf8").match(/Content-Security-Policy" content="([^"]+)"/)[1];
const sw = readFileSync(join(site, "sw.js"), "utf8").replace("__VERSION__", version).replace("__ENGINES__", engines).replace("__CSP__", csp).replace('["__FILES__"]', JSON.stringify(small));
if (sw.includes("__")) throw new Error("sw.js was not filled in");
writeFileSync(join(site, "sw.js"), sw);
console.log("site/ is ready, version", version, "-", small.length, "small files,", Math.round(all(site).reduce((n, f) => n + statSync(join(site, f)).size, 0) / 1e6), "MB in all");
