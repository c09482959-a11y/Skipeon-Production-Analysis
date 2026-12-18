const js = require("@eslint/js");
const globals = require("globals");
module.exports = [
  {
    files: ["application/**/*.js"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "script",
      globals: { ...globals.browser, ...globals.es2022, ...globals.serviceworker,
        chrome: "readonly" }
    }
  },
  {
    files: ["application/update_*.js"],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    files: ["application/health.js"],
    languageOptions: { globals: {
      SkipeonLiveDiagnosticFile: "readonly",
      SkipeonUpdateTransport: "readonly"
    } }
  }
];
