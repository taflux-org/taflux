import tseslint from "typescript-eslint";

// typescript-eslint resolves `typescript` to the 6.0 API alias (see §1.1);
// the native TS7 `tsc` is used for type-checking / CI gating, not lint.
export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "fixtures/**",
      // Not part of the product: built for an operating model nobody asked
      // for, kept because working code that is thrown away does not come back.
      // See parked/space-export/README.md.
      "parked/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: false,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);
