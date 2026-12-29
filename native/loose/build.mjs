// Usage: node native/loose/build.mjs
// Compiles the solver of loose liquid and embeds it in src/wasm/loose.ts, like native/build.mjs does with that of the jelly.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { embed } from "../embed.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], {
  cwd: here, stdio: "inherit",
  env: { ...process.env, RUSTFLAGS: "-C target-feature=+simd128" },
});
embed(readFileSync(`${here}target/wasm32-unknown-unknown/release/loose.wasm`), `${here}../../src/wasm/loose.ts`, "native/loose/build.mjs from native/loose/src");
