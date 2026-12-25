import { importX } from 'eslint-plugin-import-x'
import noOnlyTests from 'eslint-plugin-no-only-tests'
import globals from 'globals'
import { neostandard, plugins } from 'neostandard'

export default [
    {
        ignores: [
            // Contains the settings of a local copy, so is not in git
            'settings.js',
            // Libraries from elsewhere
            'public/jquery/',
            'public/js/*',
            // Our own files
            '!public/js/tags.js',
            '!public/js/utils.js'
        ]
    },
    ...neostandard(),
    plugins.promise.configs['flat/recommended'],
    plugins.n.configs['flat/recommended'],
    importX.flatConfigs.recommended,
    {
        plugins: { 'no-only-tests': noOnlyTests },
        rules: {
            '@stylistic/indent': ['error', 4, { SwitchCase: 0 }],
            'object-shorthand': 'error',
            'sort-imports': ['error', { ignoreDeclarationSort: true }],
            'import-x/order': ['error', { alphabetize: { order: 'asc' }, 'newlines-between': 'always-and-inside-groups' }],
            'import-x/first': 'error',
            'import-x/no-absolute-path': 'error',
            'import-x/no-named-default': 'error',
            'dot-notation': ['error', { allowKeywords: true }],
            'n/file-extension-in-import': 'error',
            'n/no-missing-import': 'error',
            'n/no-missing-require': 'error',
            'no-only-tests/no-only-tests': 'error',
            'promise/catch-or-return': ['error', { allowFinally: true }]
        }
    },
    {
        files: ['**/*.js'],
        languageOptions: { sourceType: 'commonjs', globals: globals.node }
    },
    {
        files: ['**/*.mjs'],
        languageOptions: { sourceType: 'module', globals: globals.node },
        rules: { 'n/no-unpublished-import': 'off' }
    },
    {
        // Its exception for a missing settings.js is only needed if there isn't a local copy
        files: ['config/index.js'],
        linterOptions: { reportUnusedDisableDirectives: 'off' }
    },
    {
        files: ['test/**'],
        languageOptions: { globals: globals.mocha },
        rules: { 'n/no-unpublished-require': 'off' } // Tests can use devDependencies
    },
    {
        files: ['public/js/**'],
        languageOptions: { sourceType: 'script', globals: { ...globals.browser, ...globals.jquery } }
    }
]
