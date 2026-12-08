import js from '@eslint/js';
import globals from 'globals';

export default [
    {
        ignores: [
            'vendor/**',
            'node_modules/**',
            'electron/node_modules/**',
            'electron/dist/**',
            '_site/**',
            'test-results/**',
            'playwright-report/**'
        ]
    },
    js.configs.recommended,
    {
        files: ['app.js', 'src/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                mqtt: 'readonly',
                QRCode: 'readonly',
                jsQR: 'readonly',
                BarcodeDetector: 'readonly',
                ClipbridgeSecurity: 'readonly',
                ClipbridgeCrypto: 'readonly',
                ClipbridgeNetwork: 'readonly',
                ClipbridgeClipboard: 'readonly',
                ClipbridgeScanner: 'readonly',
                ClipbridgeUI: 'readonly',
                module: 'readonly'
            }
        }
    },
    {
        files: ['security.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.node
            }
        }
    },
    {
        files: ['sw.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.serviceworker
            }
        }
    },
    {
        files: ['server.js', 'electron/main.js', 'electron/preload.js', 'tests/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...globals.node
            }
        }
    },
    {
        files: ['tests/**/*.mjs', 'eslint.config.mjs', 'playwright.config.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.node,
                ...globals.browser
            }
        }
    },
    {
        rules: {
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
            'no-empty': ['error', { allowEmptyCatch: true }]
        }
    }
];
