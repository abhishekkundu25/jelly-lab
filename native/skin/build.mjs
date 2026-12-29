// Usage: node native/skin/build.mjs
// Compiles the Rust in native/skin/src and embeds the module in src/wasm/skin.ts.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { embed } from "../embed.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], {
  cwd: here, stdio: "inherit",
  env: { ...process.env, RUSTFLAGS: "-C target-feature=+simd128,+bulk-memory -C link-arg=--export=__heap_base" },
});
embed(readFileSync(`${here}target/wasm32-unknown-unknown/release/skin.wasm`), `${here}../../src/wasm/skin.ts`, "native/skin/build.mjs from native/skin/src");
