import globals from 'globals';

const bugCatcherRules = {
  'no-undef': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-dupe-class-members': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-redeclare': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-self-assign': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-alert': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error'
};

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'build/**', 'docs/**']
  },
  {
    files: ['src/*.js', 'src/main/**/*.js', 'scripts/*.js'],
    ignores: [
      'src/highlight-engine.js',
      'src/subnet-calc.js',
      'src/multi-ping-utils.js',
      'src/vault-entry-utils.js'
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    },
    rules: bugCatcherRules
  },
  {
    files: [
      'src/highlight-engine.js',
      'src/subnet-calc.js',
      'src/multi-ping-utils.js',
      'src/vault-entry-utils.js'
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: {
        ...globals.node,
        ...globals.browser
      }
    },
    rules: bugCatcherRules
  },
  {
    files: ['src/renderer/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        mobaApi: 'readonly',
        Unicode11Addon: 'readonly',
        WebglAddon: 'readonly',
        NovaXHighlight: 'readonly',
        NovaXSubnetCalc: 'readonly',
        NovaXMultiPing: 'readonly',
        NovaXVaultUtils: 'readonly',
        NovaXDialogs: 'readonly',
        NovaXTunnelsUi: 'readonly',
        NovaXNetToolsUi: 'readonly',
        NovaXHighlightUi: 'readonly',
        NovaXVaultUi: 'readonly',
        NovaXSshKeysUi: 'readonly',
        NovaXSnippetsUi: 'readonly',
        NovaXSftpUi: 'readonly',
        NovaXSettingsUi: 'readonly',
        NovaXSessionTree: 'readonly',
        NovaXShortcutsUi: 'readonly'
      }
    },
    rules: bugCatcherRules
  }
];
