import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/** Builds the page of the GPU track alone, for bench/gpu.mjs. */
export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  base: "./",
  build: {
    target: "es2023", outDir: ".builds/webgpu", emptyOutDir: true, chunkSizeWarningLimit: 1500,
    rollupOptions: { input: fileURLToPath(new URL("./gpu.html", import.meta.url)) },
  },
});
