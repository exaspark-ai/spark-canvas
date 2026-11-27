import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  base: './',
  root: fileURLToPath(new URL("./web", import.meta.url)),
  plugins: [react()],
  resolve: { alias: { "@spark-canvas/contracts": fileURLToPath(new URL("./packages/contracts/src/index.ts", import.meta.url)) } },
  build: { outDir: "../dist", emptyOutDir: true },
});
