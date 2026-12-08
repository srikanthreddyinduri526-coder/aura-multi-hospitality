// Runs the Next.js CLI. If the native SWC compiler cannot be loaded (for example
// when Windows Application Control blocks unsigned .node files), it falls back
// to the official WebAssembly build of SWC and to the Webpack bundler, because
// Turbopack requires the native compiler. Elsewhere the defaults are unchanged.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const [command, ...rest] = process.argv.slice(2);
const root = path.dirname(require.resolve("next/package.json"));
const scope = path.join(root, "..", "@next");

function nativeLoads() {
  const pkgs = fs.existsSync(scope) ? fs.readdirSync(scope).filter((d) => d.startsWith("swc-") && !d.startsWith("swc-wasm")) : [];
  for (const p of pkgs) {
    try {
      require(path.join(scope, p));
      return true;
    } catch {
      // try the next candidate
    }
  }
  return false;
}

const args = [command, ...rest];
if (!nativeLoads()) {
  const src = path.join(scope, "swc-wasm-nodejs");
  const dest = path.join(root, "wasm", "@next", "swc-wasm-nodejs");
  if (fs.existsSync(src) && !fs.existsSync(path.join(dest, "wasm.js"))) {
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(src, dest, { recursive: true });
  }
  if ((command === "dev" || command === "build") && !rest.includes("--webpack")) args.push("--webpack");
  console.warn("[hims] Native SWC unavailable: using the WebAssembly compiler" + (args.includes("--webpack") ? " with Webpack." : "."));
}

const res = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), ...args], { stdio: "inherit" });
process.exit(res.status ?? 1);
