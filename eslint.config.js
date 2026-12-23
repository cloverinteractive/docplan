import js from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import prettierConfig from 'eslint-config-prettier'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

const MULTILINE_STATEMENTS = [
  'multiline-const',
  'multiline-let',
  'multiline-expression',
  'multiline-block-like',
]

export default defineConfig(
  globalIgnores(['dist', '.test-build']),

  {
    files: ['**/*.{ts,js}'],
    extends: [js.configs.recommended],
    rules: {
      'id-length': ['error', { min: 2, exceptions: ['_'], properties: 'never' }],
      'no-nested-ternary': 'error',
      'no-param-reassign': ['error', { props: true }],
      'prefer-const': 'error',
      'no-console': 'error',
    },
  },

  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression > :matches(FunctionExpression, ArrowFunctionExpression).callee',
          message: 'No IIFEs. Use a named function or constant.',
        },
        {
          selector: 'ExportDefaultDeclaration',
          message: 'Use named exports.',
        },
      ],
    },
  },

  // Node's test runner returns promises that it tracks by itself.
  {
    files: ['**/__tests__/**'],
    rules: { '@typescript-eslint/no-floating-promises': 'off' },
  },

  prettierConfig,

  // Blank lines. After prettierConfig so it is never switched off.
  {
    files: ['**/*.{ts,js}'],
    plugins: { '@stylistic': stylistic },
    rules: {
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'return' },
        { blankLine: 'always', prev: '*', next: MULTILINE_STATEMENTS },
        { blankLine: 'always', prev: MULTILINE_STATEMENTS, next: '*' },
        { blankLine: 'always', prev: 'case', next: ['case', 'default'] },
      ],
    },
  },
)
