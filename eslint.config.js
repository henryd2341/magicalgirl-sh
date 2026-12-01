import js from "@eslint/js";
import globals from "globals";
import pluginVue from "eslint-plugin-vue";
import tsParser from "@typescript-eslint/parser";
import vueParser from "vue-eslint-parser";

export default [
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      ".backup/**",
      ".limcode/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["{src,tests}/**/*.{vue,ts}"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["*.config.*", "tests/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["src/workers/**/*.ts"],
    languageOptions: { globals: globals.worker },
  },
  {
    files: ["tests/{unit,integration}/**/*.ts"],
    languageOptions: {
      globals: Object.fromEntries(
        ["describe", "it", "test", "expect", "vi", "beforeEach", "afterEach", "beforeAll", "afterAll"]
          .map((name) => [name, "readonly"]),
      ),
    },
  },
  ...pluginVue.configs["flat/recommended"],
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
    },
  },
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        ecmaVersion: "latest",
        sourceType: "module",
        extraFileExtensions: [".vue"],
      },
    },
    rules: {
      "vue/multi-word-component-names": "off",
      "vue/max-attributes-per-line": "off",
      "vue/html-self-closing": "off",
      "vue/singleline-html-element-content-newline": "off",
    },
  },
];
