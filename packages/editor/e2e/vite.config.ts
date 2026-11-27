import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

/** Serves the browser-test harness (e2e/harness) with the editor's sources. */
export default defineConfig({
  root: fileURLToPath(new URL("./harness", import.meta.url)),
  plugins: [react()],
  server: { port: 5188, strictPort: true },
});
