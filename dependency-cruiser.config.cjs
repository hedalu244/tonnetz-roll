const standaloneModules = ['ports', 'ui', 'runtime', 'composition'];

const forbidden = [
  {
    name: 'no-circular',
    severity: 'error',
    from: {},
    to: { circular: true },
  },
  {
    name: 'core-only-core',
    severity: 'error',
    from: { path: '^src/core/' },
    to: { path: '^src/(?!core/)' },
  },
  {
    name: 'core-midi-importers-are-boundary-only',
    severity: 'error',
    from: {
      path: '^src/',
      pathNot: [
        '^src/core/midi/',
        '^src/adapters/(smf|web-midi|soundfont)/',
        '^src/application/interaction/step-input\\.ts$',
        '^src/application/interaction/recording\\.ts$',
        '^src/application/transport/midi-output\\.ts$',
        '^src/runtime/(step-input|state)\\.ts$',
        '^src/ports/',
        '^src/composition/',
      ],
    },
    to: { path: '^src/core/midi/' },
  },
  {
    name: 'core-no-runtime-dependencies',
    severity: 'error',
    from: { path: '^src/core/' },
    to: {
      dependencyTypes: [
        'npm',
        'npm-dev',
        'npm-optional',
        'npm-peer',
        'npm-bundled',
        'npm-no-pkg',
        'npm-unknown',
      ],
    },
  },
  {
    name: 'application-only-core-and-ports',
    severity: 'error',
    from: { path: '^src/application/' },
    to: { path: '^src/(?!core/|ports/|application/)' },
  },
  {
    name: 'ports-only-core-and-ports',
    severity: 'error',
    from: { path: '^src/ports/' },
    to: { path: '^src/(?!core/|ports/)' },
  },
  {
    name: 'adapters-only-ports-and-core',
    severity: 'error',
    from: { path: '^src/adapters/([^/]+)/' },
    to: { path: '^src/(?!core/|ports/|adapters/$1/)' },
  },
  {
    name: 'runtime-only-application-ports-and-core',
    severity: 'error',
    from: { path: '^src/runtime/' },
    to: { path: '^src/(?!core/|ports/|application/|runtime/)' },
  },
  {
    name: 'ui-only-application-and-core',
    severity: 'error',
    from: { path: '^src/ui/' },
    to: { path: '^src/(?!application/|core/|ui/)' },
  },
  {
    name: 'ui-core-imports-must-be-type-only',
    severity: 'error',
    from: { path: '^src/ui/' },
    to: {
      path: '^src/core/',
      dependencyTypesNot: [
        'type-only',
        'type-import',
        'triple-slash-type-reference',
      ],
    },
  },
  {
    name: 'no-deep-imports-between-folder-modules',
    severity: 'error',
    from: { path: '^src/(core|application|adapters)/([^/]+)/' },
    to: {
      path: '^src/(core|application|adapters)/[^/]+/',
      pathNot: [
        '^src/$1/$2/',
        '^src/(core|application|adapters)/[^/]+/index\\.ts$',
      ],
    },
  },
  {
    name: 'no-deep-imports-into-folder-modules-from-outside',
    severity: 'error',
    from: { pathNot: '^src/(core|application|adapters)/[^/]+/' },
    to: {
      path: '^src/(core|application|adapters)/[^/]+/',
      pathNot: '^src/(core|application|adapters)/[^/]+/index\\.ts$',
    },
  },
  ...standaloneModules.map((moduleName) => ({
    name: `no-deep-imports-into-${moduleName}`,
    severity: 'error',
    from: { pathNot: `^src/${moduleName}/` },
    to: {
      path: `^src/${moduleName}/`,
      pathNot: `^src/${moduleName}/index\\.ts$`,
    },
  })),
];

module.exports = {
  forbidden,
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
  },
};
