import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Where the editor's backend lives.
 *
 * The editor must talk to a server started with `TAFLUX_ACTOR=human`: the
 * governance tools — create_bundle, file_note, set_bundle_roles —
 * are not merely refused on the agent endpoint, they are not registered there
 * at all. Pointed at an agent server, the editor gets "Tool not found" for
 * every one of them, which reads like a broken build rather than the wrong
 * port.
 *
 * Configurable because one machine commonly runs both: an agent endpoint for
 * an MCP client and a human endpoint for the editor. Hard-coding one port
 * meant the two silently competed for it.
 *
 *     TAFLUX_EDITOR_BACKEND=http://127.0.0.1:8849 pnpm dev
 */
const backend = process.env["TAFLUX_EDITOR_BACKEND"] ?? "http://127.0.0.1:8848";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/mcp": { target: backend, changeOrigin: true },
      // Sign-in (ADR 0011): the editor asks /auth/me at start.
      "/auth": { target: backend, changeOrigin: true },
    },
  },
});
