import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier/flat";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // A pattern without a slash matches only at the root, so `dist` alone would miss backend/dist.
  { ignores: ["**/dist/", "docs/", ".claude/", ".superpowers/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["backend/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["frontend/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  eslintConfigPrettier,
);
