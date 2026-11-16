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
  test('round trips project data, maps, and track views without changing input', () => {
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
            pitch: { basisId: base.space.basis.id, coord: { u: -7, v: 5 } },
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
        scaleMap: [
          { at: 0 as Tick, scale: { fifths: 2, mode: 'major' } },
          { at: 960 as Tick, scale: { fifths: -4, mode: 'minor' } },
        ],
        conductorEvents: [
          { tick: 120 as Tick, event: { type: 'marker', text: 'Verse' } },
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
    const text = encoded(project, trackViews);
    const result = decodeProject(text);

    expect(text).toContain('"formatVersion": 0');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project).toEqual(project);
    expect(result.value.trackViews).toEqual(trackViews);
    expect(result.value.diagnostics).toEqual([]);
    expect({ project, trackViews }).toEqual(original);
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
      label: 'explicit default scale',
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    },
    {
      label: 'modulation',
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 3, mode: 'major' as const } },
        { at: 960 as Tick, scale: { fifths: -4, mode: 'minor' as const } },
      ],
    },
  ])('round trips scaleMap: $label', ({ scaleMap }) => {
    const project = deepFreeze(createProject({ scaleMap }));
    const result = decodeProject(encoded(project));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.project.scaleMap).toEqual(scaleMap);
    expect(JSON.parse(encoded(project))).toMatchObject({
      formatVersion: 0,
      project: { scaleMap },
    });
  });

  test('preserves explicitly empty timeline maps', () => {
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

  test('fills missing view fields and tracks, and reports unknown track views', () => {
    const project = createProject({
      tracks: [
        ...createProject().tracks,
        {
          id: 'track-2' as TrackId,
          name: 'Second',
          midiChannel: 1,
          color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
          passthrough: [],
        },
      ],
    });
    const result = decodeProject(
      JSON.stringify({
        formatVersion: 0,
        project,
        trackViews: {
          'track-1': { visible: false },
          'removed-track': { visible: true },
        },
      }),
    );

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
    const result = decodeProject(
      JSON.stringify({ formatVersion: 0, project: createProject() }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.trackViews['track-1' as TrackId]).toBe(
      DEFAULT_TRACK_VIEW,
    );
    expect(result.value.diagnostics).toEqual([]);
  });

  test('rejects a master project with a null track color', () => {
    const project = createProject();
    const invalid = {
      ...project,
      tracks: project.tracks.map((track) => ({ ...track, color: null })),
    };

    expect(
      decodeProject(
        JSON.stringify({ formatVersion: 0, project: invalid, trackViews: {} }),
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidProject' },
    });
  });

  test('keeps current passthrough key signatures without moving them to scaleMap', () => {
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

  test('rejects invalid track colors on save', () => {
    const current = createProject();
    const invalid = deepFreeze({
      ...current,
      tracks: [
        { ...current.tracks[0]!, color: { l: 0.5, c: -1, h: 30, alpha: 1 } },
      ],
    });
    expect(encodeProject(invalid, {})).toMatchObject({
      ok: false,
      error: { code: 'EncodeFailed' },
    });
  });

  test('rejects unsupported envelope and project versions and invalid project data', () => {
    const invalidJson = decodeProject('{');
    expect(invalidJson).toMatchObject({
      ok: false,
      error: { code: 'InvalidJson' },
    });

    const badEnvelope = decodeProject(
      JSON.stringify({ formatVersion: '0', project: {}, trackViews: {} }),
    );
    expect(badEnvelope).toMatchObject({
      ok: false,
      error: { code: 'InvalidFormat' },
    });

    const unsupported = decodeProject(
      JSON.stringify({ formatVersion: 1, project: createProject() }),
    );
    expect(unsupported).toMatchObject({
      ok: false,
      error: { code: 'UnknownVersion' },
    });

    const mismatched = decodeProject(
      JSON.stringify({
        formatVersion: 0,
        project: { ...createProject(), schemaVersion: 1 },
      }),
    );
    expect(mismatched).toMatchObject({
      ok: false,
      error: { code: 'InvalidProject' },
    });

    const missingMusicData = { ...createProject() } as Record<string, unknown>;
    delete missingMusicData.scaleMap;
    const missing = decodeProject(
      JSON.stringify({ formatVersion: 0, project: missingMusicData }),
    );
    expect(missing).toMatchObject({
      ok: false,
      error: { code: 'InvalidProject' },
    });

    const base = createProject();
    const invalidReference = createProject({
      notes: [{ ...base.notes[0]!, trackId: 'missing-track' as TrackId }],
    });
    const rejectedReference = decodeProject(
      JSON.stringify({ formatVersion: 0, project: invalidReference }),
    );
    expect(rejectedReference).toMatchObject({
      ok: false,
      error: { code: 'InvalidProject' },
    });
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
