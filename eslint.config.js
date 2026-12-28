import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  { ignores: ['**/dist/', '**/coverage/', '**/.data/', '**/playwright-report/', '**/test-results/'] },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-await-in-loop': 'off',
      'no-console': 'off',
    },
  },
  { files: ['server/**/*.js', 'e2e/**/*.js', '*.js'], languageOptions: { globals: globals.node } },
  // Everything the server logs goes through core/logger.js. The mailer prints unsent emails in development.
  { files: ['server/src/**/*.js'], ignores: ['server/src/core/logger.js', 'server/src/core/mailer.js'], rules: { 'no-console': 'error' } },
  { files: ['server/tests/**/*.js'], languageOptions: { globals: globals.jest } },
  {
    files: ['client/**/*.{js,jsx}'],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
];
