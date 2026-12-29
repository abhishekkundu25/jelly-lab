// Usage: node native/build.mjs
// Compiles the Rust in native/src and embeds the module in src/wasm/module.ts, so that every bundler and plain Node can load it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { embed } from "./embed.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], {
  cwd: here, stdio: "inherit",
  env: { ...process.env, RUSTFLAGS: "-C target-feature=+simd128 -C link-arg=--export=__heap_base" },
});
embed(readFileSync(`${here}target/wasm32-unknown-unknown/release/jelly.wasm`), `${here}../src/wasm/module.ts`, "native/build.mjs from native/src");
