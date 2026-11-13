import { SMF_MAX_PPQ, ok } from '../values';
import type { Project, Result, ValidationIssue } from '../types';
import { addIssue, isRecord, issueResult } from './shared';
import { readSpace } from './space';
import { readPassthroughEvents, readTracks } from './tracks';
import { readNotes } from './notes';
import { readMeterMap, readScaleMap, readTempoMap } from './timeline';

export function validateProject(
  input: unknown,
): Result<Project, readonly ValidationIssue[]> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    addIssue(
      issues,
      '$',
      'invalid-project',
      'Project はオブジェクトである必要があります。',
    );
    return issueResult(issues);
  }

  if (input.schemaVersion !== 0) {
    addIssue(
      issues,
      'schemaVersion',
      'unsupported-schema-version',
      'schemaVersion は 0 である必要があります。',
    );
  }
  const title = input.title;
  if (typeof title !== 'string') {
    addIssue(
      issues,
      'title',
      'invalid-title',
      'title は文字列である必要があります。',
    );
  }
  const ppq = input.ppq;
  if (
    typeof ppq !== 'number' ||
    !Number.isInteger(ppq) ||
    ppq < 1 ||
    ppq > SMF_MAX_PPQ
  ) {
    addIssue(
      issues,
      'ppq',
      'invalid-ppq',
      `ppq は 1..${SMF_MAX_PPQ} の整数である必要があります。`,
    );
  }

  const space = readSpace(input.space, issues);
  const trackIds = new Set<string>();
  const tracks = readTracks(input.tracks, issues, trackIds);
  const conductorEvents = readPassthroughEvents(
    input.conductorEvents,
    'conductorEvents',
    issues,
  );
  const rawSpace = isRecord(input.space) ? input.space : undefined;
  const rawBasis =
    rawSpace !== undefined && isRecord(rawSpace.basis)
      ? rawSpace.basis
      : undefined;
  const rawBasisId = rawBasis?.id;
  const notes = readNotes(
    input.notes,
    issues,
    trackIds,
    typeof rawBasisId === 'string' ? rawBasisId : undefined,
  );
  const tempoMap = readTempoMap(input.tempoMap, issues);
  const meterMap = readMeterMap(input.meterMap, issues);
  const scaleMap = readScaleMap(input.scaleMap, issues);

  if (issues.length > 0) {
    return issueResult(issues);
  }

  return ok({
    schemaVersion: 0,
    title: title as string,
    ppq: ppq as number,
    space,
    tracks,
    conductorEvents,
    notes,
    tempoMap,
    meterMap,
    scaleMap,
  });
}
