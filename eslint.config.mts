import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: ['node_modules/**', 'dist/**', 'client/dist/**', 'coverage/**', '.superpowers/**'],
  },
  {
    files: ['eslint.config.mts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
  // Lab 10 static security analysis. Every rule from the plugin's recommended set runs as an
  // error (the preset only warns) so a security finding always fails `npm run lint` and CI.
  {
    files: ['src/**/*.ts'],
    plugins: { security },
    rules: Object.fromEntries(
      Object.keys(security.configs.recommended.rules ?? {}).map((rule: string) => [rule, 'error']),
    ),
  },
  // Reviewed exceptions (Lab 10, approved by the user). These rules flag any non-literal argument,
  // so they cannot tell a validated path from an attacker-controlled one. Each exception is
  // limited to one file and one rule; see docs/security-audit.md (finding SA-09).
  {
    // Paths come from readdir('src'), the AUTO_FIX_LOG_PATH `*.log` allowlist in
    // src/config/autoHeal.ts, and agent patches that must name an existing editable src file.
    files: ['src/scripts/autoHeal.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // The pattern is read from the repository's own docs/openapi.json, not from request input.
    files: ['src/tests/contract.helper.ts'],
    rules: { 'security/detect-non-literal-regexp': 'off' },
  },
  {
    files: ['src/routes/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['mongoose', 'mongodb'],
          patterns: ['**/services/**', '**/models/**'],
        },
      ],
    },
  },
  {
    files: ['src/controllers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: ['mongoose', 'mongodb'], patterns: ['**/models/**'] },
      ],
    },
  },
  {
    files: ['src/services/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['express', 'mongodb'],
          patterns: ['**/controllers/**', '**/routes/**'],
        },
      ],
    },
  },
  {
    files: ['src/models/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['express', 'mongodb'],
          patterns: ['**/services/**', '**/controllers/**', '**/routes/**'],
        },
      ],
    },
  },
  {
    files: ['src/config/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['express', 'mongoose', 'mongodb'],
          patterns: ['**/services/**', '**/controllers/**', '**/routes/**', '**/models/**'],
        },
      ],
    },
  },
  {
    files: ['src/scripts/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['express', 'mongoose', 'mongodb'],
          patterns: ['**/controllers/**', '**/routes/**', '**/models/**'],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,cjs,mjs,jsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'Program', message: 'Use TypeScript for authored source and tooling files.' },
      ],
    },
  },
);
