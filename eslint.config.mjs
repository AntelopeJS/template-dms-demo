import dms from "@antelopejs/dms-eslint-plugin";
import typescriptParser from "@typescript-eslint/parser";
import vue from "eslint-plugin-vue";
import { defineConfig } from "eslint/config";

export default defineConfig({
  basePath: "frontend-vue",
  extends: [
    vue.configs["flat/base"],
    {
      files: ["**/*.vue"],
      languageOptions: { parserOptions: { parser: typescriptParser } },
    },
    {
      files: ["**/*.{ts,mts,cts,tsx}"],
      languageOptions: { parser: typescriptParser },
    },
    dms.configs.recommended,
  ],
});
