import { describe, expect, test } from 'vitest';
import { decodeProject, encodeProject } from '../../src/adapters/project-json';
import { DEFAULT_TRACK_VIEW } from '../../src/core/model';
import type { NoteId, Tick, TrackId, TrackView } from '../../src/core/model';
import { createProject, deepFreeze } from '../fixtures/project';

function encoded(
  project = createProject(),
  trackViews: Readonly<Record<TrackId, TrackView>> = {},
): string {
  const result = encodeProject(project, trackViews);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('C08 project JSON', () => {
  test('round trips all project data and track views without changing the input', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        title: '保存対象',
        ppq: 480,
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              {
                tick: 240 as Tick,
                event: {
                  type: 'controller',
                  channel: 0,
                  controllerType: 64,
                  value: 127,
                },
              },
            ],
          },
          {
            id: 'track-2' as TrackId,
            name: 'Second',
            midiChannel: 2,
            colorIndex: 1,
            color: { l: 0.72, c: 0.18, h: 315, alpha: 0.9 },
            passthrough: [],
          },
        ],
        notes: [
          ...base.notes,
          {
            ...base.notes[0]!,
            id: 'note-2' as NoteId,
            trackId: 'track-2' as TrackId,
            pitch: {
              basisId: base.space.basis.id,
              coord: { u: -7, v: 5 },
            },
            start: 480 as Tick,
          },
        ],
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 400000 },
          { at: 480 as Tick, microsecondsPerQuarter: 600000 },
        ],
        meterMap: [
          { at: 0 as Tick, numerator: 3, denominator: 4 },
          { at: 480 as Tick, numerator: 5, denominator: 8 },
        ],
        conductorEvents: [
          {
            tick: 120 as Tick,
            event: { type: 'marker', text: 'Verse' },
          },
        ],
      }),
    );
    const trackViews = deepFreeze({
      ['track-1' as TrackId]: {
        visible: false,
        locked: false,
        muted: true,
        soloed: false,
      },
      ['track-2' as TrackId]: {
        visible: true,
        locked: true,
        muted: false,
        soloed: true,
      },
    });
    const original = structuredClone({ project, trackViews });

    const result = decodeProject(encoded(project, trackViews));

    expect(encoded(project, trackViews)).toContain('"formatVersion": 5');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project).toEqual(project);
    expect(result.value.trackViews).toEqual(trackViews);
    expect(result.value.diagnostics).toEqual([]);
    expect({ project, trackViews }).toEqual(original);
  });

  test('migrates the fixed format version 1 fixture and preserves its input', () => {
    const legacyProject = deepFreeze({
      schemaVersion: 1,
      title: 'Legacy fixture',
      ppq: 960,
      space: {
        basis: {
          id: 'legacy-basis',
          generators: [
            { two: 5, three: -3 },
            { two: -6, three: 4 },
          ],
        },
        tuning: {
          kind: 'equal-step',
          originHz: 261.625565,
          periodRatio: { numerator: 2, denominator: 1 },
          stepsPerPeriod: 12,
          generatorSteps: [7, 4],
        },
      },
      tracks: [
        { id: 'legacy-one', name: 'First', midiChannel: 0 },
        { id: 'legacy-two', name: 'Second', midiChannel: 1 },
      ],
      notes: [],
      tempoMap: [{ at: 0, microsecondsPerQuarter: 500000 }],
      meterMap: [{ at: 0, numerator: 4, denominator: 4 }],
    });
    const before = structuredClone(legacyProject);

    const result = decodeProject(
      JSON.stringify({ formatVersion: 1, project: legacyProject }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.project.schemaVersion).toBe(5);
      expect(result.value.project.scaleMap).toEqual([]);
      expect(
        result.value.project.tracks.map(({ colorIndex }) => colorIndex),
      ).toEqual([0, 1]);
      expect(
        result.value.project.tracks.map(({ passthrough }) => passthrough),
      ).toEqual([[], []]);
      expect(result.value.project.conductorEvents).toEqual([]);
    }
    expect(legacyProject).toEqual(before);
  });

  test('migrates format version 2 by adding empty event arrays', () => {
    const oldProject = structuredClone(createProject()) as unknown as Record<
      string,
      unknown
    >;
    oldProject.schemaVersion = 2;
    delete oldProject.conductorEvents;
    const tracks = oldProject.tracks as Array<Record<string, unknown>>;
    tracks.forEach((track) => delete track.passthrough);

    const result = decodeProject(
      JSON.stringify({ formatVersion: 2, project: oldProject }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.project.schemaVersion).toBe(5);
      expect(result.value.project.scaleMap).toEqual([]);
      expect(result.value.project.tracks[0]?.passthrough).toEqual([]);
      expect(result.value.project.conductorEvents).toEqual([]);
    }
  });

  test('moves valid v3 key signatures to scaleMap in stored order', () => {
    const first = createProject().tracks[0]!;
    const second = {
      id: 'track-2' as TrackId,
      name: 'Second',
      midiChannel: 1,
      colorIndex: 1,
      color: null,
      passthrough: [
        {
          tick: 120 as Tick,
          event: { type: 'keySignature', key: 2, scale: 1 },
        },
        {
          tick: 80 as Tick,
          event: { type: 'keySignature', key: -2, scale: 0 },
        },
        { tick: 130 as Tick, event: { type: 'marker', text: 'keep' } },
      ],
    };
    const projectV3 = structuredClone(
      createProject({
        tracks: [
          {
            ...first,
            passthrough: [
              {
                tick: 120 as Tick,
                event: { type: 'keySignature', key: 2, scale: 0 },
              },
              { tick: 125 as Tick, event: { type: 'text', text: 'keep too' } },
            ],
          },
          second,
        ],
        conductorEvents: [
          {
            tick: 120 as Tick,
            event: { type: 'keySignature', key: 1, scale: 0 },
          },
          { tick: 100 as Tick, event: { type: 'marker', text: 'intro' } },
        ],
      }),
    ) as unknown as Record<string, unknown>;
    projectV3.schemaVersion = 3;
    delete projectV3.scaleMap;
    const original = structuredClone(projectV3);

    const result = decodeProject(
      JSON.stringify({ formatVersion: 3, project: projectV3 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.scaleMap).toEqual([
      { at: 80, scale: { fifths: -2, mode: 'major' } },
      { at: 120, scale: { fifths: 2, mode: 'minor' } },
    ]);
    expect(result.value.project.conductorEvents).toEqual([
      { tick: 100, event: { type: 'marker', text: 'intro' } },
    ]);
    expect(
      result.value.project.tracks.map(({ passthrough }) => passthrough),
    ).toEqual([
      [{ tick: 125, event: { type: 'text', text: 'keep too' } }],
      [{ tick: 130, event: { type: 'marker', text: 'keep' } }],
    ]);
    expect(result.value.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'conflicting-key-signature-repaired',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
    );
    expect(
      result.value.diagnostics.find(
        ({ code }) => code === 'conflicting-key-signature-repaired',
      )?.message,
    ).toContain('tick 120');
    expect(projectV3).toEqual(original);
  });

  test('keeps invalid v3 key signatures and reports their locations', () => {
    const base = createProject();
    const projectV3 = structuredClone(
      createProject({
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              {
                tick: 60 as Tick,
                event: { type: 'keySignature', key: 0, scale: 2 },
              },
            ],
          },
        ],
      }),
    ) as unknown as Record<string, unknown>;
    projectV3.schemaVersion = 3;
    delete projectV3.scaleMap;
    projectV3.conductorEvents = [
      { tick: 50, event: { type: 'keySignature', key: 8, scale: 0 } },
    ];

    const result = decodeProject(
      JSON.stringify({ formatVersion: 3, project: projectV3 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.scaleMap).toEqual([]);
    expect(result.value.project.conductorEvents).toEqual([
      { tick: 50, event: { type: 'keySignature', key: 8, scale: 0 } },
    ]);
    expect(result.value.project.tracks[0]?.passthrough).toEqual([
      { tick: 60, event: { type: 'keySignature', key: 0, scale: 2 } },
    ]);
    expect(result.value.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'invalid-key-signature-preserved',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
    );
  });

  test('keeps v3 default tempo and meter points while adding an empty scaleMap', () => {
    const projectV3 = structuredClone(createProject()) as unknown as Record<
      string,
      unknown
    >;
    projectV3.schemaVersion = 3;
    delete projectV3.scaleMap;

    const result = decodeProject(
      JSON.stringify({ formatVersion: 3, project: projectV3 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500000 },
    ]);
    expect(result.value.project.meterMap).toEqual([
      { at: 0, numerator: 4, denominator: 4 },
    ]);
    expect(result.value.project.scaleMap).toEqual([]);
  });

  test.each([
    { label: 'empty', scaleMap: [] },
    {
      label: 'first point after zero',
      scaleMap: [
        { at: 480 as Tick, scale: { fifths: -2, mode: 'major' as const } },
      ],
    },
    {
      label: 'explicit C major',
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    },
    {
      label: 'modulation and minor mode',
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 3, mode: 'major' as const } },
        { at: 960 as Tick, scale: { fifths: -4, mode: 'minor' as const } },
      ],
    },
  ])('round trips v5 scaleMap: $label', ({ scaleMap }) => {
    const project = deepFreeze(createProject({ scaleMap }));
    const result = decodeProject(encoded(project));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.scaleMap).toEqual(scaleMap);
    expect(JSON.parse(encoded(project))).toMatchObject({
      formatVersion: 5,
      project: { scaleMap },
    });
  });

  test('writes empty maps without inserting TimelineDefaults', () => {
    const project = deepFreeze(
      createProject({ tempoMap: [], meterMap: [], scaleMap: [] }),
    );
    const text = encoded(project);
    const result = decodeProject(text);

    expect(JSON.parse(text).project).toMatchObject({
      tempoMap: [],
      meterMap: [],
      scaleMap: [],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.project.tempoMap).toEqual([]);
      expect(result.value.project.meterMap).toEqual([]);
      expect(result.value.project.scaleMap).toEqual([]);
    }
  });

  test('reads v4 passthrough key signatures without migrating them', () => {
    const project = deepFreeze(
      createProject({
        conductorEvents: [
          {
            tick: 120 as Tick,
            event: { type: 'keySignature', key: 2, scale: 0 },
          },
        ],
      }),
    );
    const result = decodeProject(encoded(project));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.scaleMap).toEqual([]);
    expect(result.value.project.conductorEvents).toEqual(
      project.conductorEvents,
    );
    expect(result.value.diagnostics).toEqual([]);
  });

  test('fills missing view fields and missing tracks, and discards unknown track views with a diagnostic', () => {
    const base = createProject();
    const project = createProject({
      tracks: [
        ...base.tracks,
        {
          id: 'track-2' as TrackId,
          name: 'Second',
          midiChannel: 1,
          colorIndex: 1,
          color: null,
          passthrough: [],
        },
      ],
    });
    const projectV3 = {
      ...project,
      schemaVersion: 3,
    } as Record<string, unknown>;
    delete projectV3.scaleMap;
    const text = JSON.stringify({
      formatVersion: 3,
      project: projectV3,
      trackViews: {
        'track-1': { visible: false },
        'removed-track': { visible: true },
      },
    });

    const result = decodeProject(text);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.trackViews['track-1' as TrackId]).toEqual({
      ...DEFAULT_TRACK_VIEW,
      visible: false,
    });
    expect(result.value.trackViews['track-2' as TrackId]).toBe(
      DEFAULT_TRACK_VIEW,
    );
    expect(result.value.diagnostics).toEqual([
      expect.objectContaining({ code: 'unknown-track-view', severity: 'info' }),
    ]);
  });

  test('loads files without trackViews using default views', () => {
    const project = createProject();
    const result = decodeProject(JSON.stringify({ formatVersion: 5, project }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.trackViews['track-1' as TrackId]).toBe(
      DEFAULT_TRACK_VIEW,
    );
    expect(result.value.diagnostics).toEqual([]);
  });

  test('migrates format v4 tracks to automatic colors and rejects invalid colors on save', () => {
    const current = createProject();
    const legacy = structuredClone(current) as unknown as Record<
      string,
      unknown
    >;
    legacy.schemaVersion = 4;
    const tracks = legacy.tracks as Array<Record<string, unknown>>;
    tracks.forEach((track) => delete track.color);

    const migrated = decodeProject(
      JSON.stringify({ formatVersion: 4, project: legacy }),
    );
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.value.project.schemaVersion).toBe(5);
      expect(migrated.value.project.tracks.map(({ color }) => color)).toEqual([
        null,
      ]);
      expect(migrated.value.project.notes).toEqual(current.notes);
      expect(migrated.value.project).toEqual(current);
    }

    const invalid = deepFreeze({
      ...current,
      tracks: [
        {
          ...current.tracks[0]!,
          color: { l: 0.5, c: -1, h: 30, alpha: 1 },
        },
      ],
    });
    expect(encodeProject(invalid, {})).toMatchObject({
      ok: false,
      error: { code: 'EncodeFailed' },
    });
  });

  test('reports syntax, envelope, version, and invalid project errors', () => {
    const base = createProject();
    const invalidProject = createProject({
      notes: [
        {
          ...base.notes[0]!,
          trackId: 'missing-track' as TrackId,
        },
      ],
    });

    const invalidJson = decodeProject('{');
    expect(invalidJson.ok).toBe(false);
    if (!invalidJson.ok) expect(invalidJson.error.code).toBe('InvalidJson');

    const invalidFormat = decodeProject(
      JSON.stringify({ formatVersion: '1', project: {}, trackViews: {} }),
    );
    expect(invalidFormat.ok).toBe(false);
    if (!invalidFormat.ok)
      expect(invalidFormat.error.code).toBe('InvalidFormat');

    const unknownVersion = decodeProject(
      JSON.stringify({ formatVersion: 6, project: {}, trackViews: {} }),
    );
    expect(unknownVersion.ok).toBe(false);
    if (!unknownVersion.ok)
      expect(unknownVersion.error.code).toBe('UnknownVersion');

    const rejectedProject = decodeProject(
      JSON.stringify({ formatVersion: 5, project: invalidProject }),
    );
    expect(rejectedProject.ok).toBe(false);
    if (!rejectedProject.ok)
      expect(rejectedProject.error.code).toBe('InvalidProject');
  });

  test('accepts valid non-12 equal-step tunings', () => {
    const base = createProject();
    const project = createProject({
      space: {
        ...base.space,
        tuning: {
          kind: 'equal-step',
          originHz: 440,
          periodRatio: { numerator: 2, denominator: 1 },
          stepsPerPeriod: 19,
          generatorSteps: [11, 7],
        },
      },
    });

    const decoded = decodeProject(encoded(project));

    expect(decoded.ok).toBe(true);
    if (decoded.ok)
      expect(decoded.value.project.space.tuning).toEqual(project.space.tuning);
  });
});
