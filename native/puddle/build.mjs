// Usage: node native/puddle/build.mjs
// Compiles the Rust in native/puddle/src and embeds the module in src/wasm/puddle.ts.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { embed } from "../embed.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], {
  cwd: here, stdio: "inherit",
  env: { ...process.env, RUSTFLAGS: "-C target-feature=+simd128,+bulk-memory" },
});
embed(readFileSync(`${here}target/wasm32-unknown-unknown/release/puddle.wasm`), `${here}../../src/wasm/puddle.ts`, "native/puddle/build.mjs from native/puddle/src");
