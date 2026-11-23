import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const nondeterministicGlobalSyntax = [
  {
    selector:
      'CallExpression[callee.object.name="Date"][callee.property.name="now"]',
    message: '現在時刻は引数として受け取ってください。',
  },
  {
    selector: 'NewExpression[callee.name="Date"]',
    message: '現在時刻は引数として受け取ってください。',
  },
  {
    selector:
      'CallExpression[callee.object.name="Math"][callee.property.name="random"]',
    message: '乱数は引数として受け取ってください。',
  },
];

const midiNamespaceSyntax = [
  {
    selector:
      'ImportDeclaration[source.value=/core\\/model$/] > ImportNamespaceSpecifier',
    message:
      'MIDI model values must be imported by name from an allowed boundary.',
  },
  {
    selector:
      'ImportDeclaration[source.value="../model"] > ImportNamespaceSpecifier',
    message:
      'MIDI model values must be imported by name from an allowed boundary.',
  },
  {
    selector:
      'ExportNamedDeclaration[source.value=/core\\/model$/] > ExportNamespaceSpecifier',
    message:
      'MIDI model values must be re-exported by name from an allowed boundary.',
  },
  {
    selector:
      'ExportNamedDeclaration[source.value="../model"] > ExportNamespaceSpecifier',
    message:
      'MIDI model values must be re-exported by name from an allowed boundary.',
  },
  {
    selector: 'ExportAllDeclaration[source.value=/core\\/model$/]',
    message:
      'MIDI model values must be re-exported by name from an allowed boundary.',
  },
  {
    selector: 'ExportAllDeclaration[source.value="../model"]',
    message:
      'MIDI model values must be re-exported by name from an allowed boundary.',
  },
];

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'memos/**',
      'coverage/**',
      'test-results/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['dependency-cruiser.config.cjs'],
    languageOptions: {
      globals: {
        module: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/exhaustive-deps': 'warn',
      'react-hooks/rules-of-hooks': 'error',
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: [
      'src/core/model/**',
      'src/core/midi/**',
      'src/adapters/smf/**',
      'src/adapters/web-midi/**',
      'src/application/interaction/step-input.ts',
      'src/application/interaction/recording.ts',
      'src/application/transport/midi-output.ts',
      'src/ports/**',
      'src/composition/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/core/model', '../model'],
              importNames: ['MidiNote', 'makeMidiNote', 'MIDI_NOTE_MAX'],
              message:
                'MIDI note values are available only at MIDI and configuration boundaries.',
            },
          ],
        },
      ],
      'no-restricted-syntax': ['error', ...midiNamespaceSyntax],
    },
  },
  {
    files: ['src/core/**/*.ts', 'src/application/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'navigator',
        'AudioContext',
        'performance',
        'setTimeout',
        'setInterval',
        'requestAnimationFrame',
        'fetch',
      ],
      'no-restricted-syntax': [
        'error',
        ...nondeterministicGlobalSyntax,
        ...midiNamespaceSyntax,
      ],
    },
  },
  eslintConfigPrettier,
);
