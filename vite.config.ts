import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { target: "es2023", chunkSizeWarningLimit: 1500, rollupOptions: { input: ["index.html", "field.html"] } },
});
