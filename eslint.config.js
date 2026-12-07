import globals from 'globals';
export default [
  { ignores: ['node_modules/**', 'vendor/**', 'tests/**'] },
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser, CloseWatcher: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }] }
  },
  { files: ['sw.js'], languageOptions: { globals: { ...globals.serviceworker } } }
];
