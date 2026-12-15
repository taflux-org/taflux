import { defineConfig } from "tsdown";

// The same files as before in dist/ (ADR 0090): `exports` in package.json
// and every package that imports this one name dist/index.js and
// dist/index.d.ts. With fixedExtension tsdown would write .mjs/.d.mts on
// Node, and those imports would find nothing.
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: "esm",
  platform: "node",
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  clean: true,
});
