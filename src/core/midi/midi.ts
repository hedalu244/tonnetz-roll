import { err, makeMidiNote, MIDI_NOTE_MAX, ok } from '../model';
import type {
  LatticePitch,
  MidiNote,
  MusicalSpace,
  RepresentativeProjection,
  Result,
} from '../model';
import { inspectPitchSpace, representGridStep } from '../pitch';
import type { PitchMappingErrorCode } from '../pitch';

export type MidiPitchReference = Readonly<{
  note: number;
  hz: number;
  toleranceSemitones: number;
}>;

export type MidiPitchMappingErrorCode =
  PitchMappingErrorCode | 'UnsupportedTuning' | 'OutOfMidiRange';

export type MidiPitchMappingError = Readonly<{
  code: MidiPitchMappingErrorCode;
  message: string;
}>;

function mappingError(
  code: MidiPitchMappingErrorCode,
  message: string,
): MidiPitchMappingError {
  return Object.freeze({ code, message });
}

function isValidOrigin(originHz: number): boolean {
  return Number.isFinite(originHz) && originHz > 0;
}

function originMidiNote(
  space: MusicalSpace,
  reference: MidiPitchReference,
): number | null {
  if (
    !Number.isInteger(reference.note) ||
    reference.note < 0 ||
    reference.note > MIDI_NOTE_MAX ||
    !isValidOrigin(reference.hz) ||
    !Number.isFinite(reference.toleranceSemitones) ||
    reference.toleranceSemitones < 0
  ) {
    return null;
  }
  const originNote =
    reference.note +
    12 * (Math.log2(space.tuning.originHz) - Math.log2(reference.hz));
  if (!Number.isFinite(originNote)) return null;
  const nearestNote = Math.round(originNote);
  if (
    !Number.isSafeInteger(nearestNote) ||
    Math.abs(originNote - nearestNote) > reference.toleranceSemitones
  ) {
    return null;
  }
  return nearestNote;
}

function mappingOriginMidiNote(
  space: MusicalSpace,
  reference: MidiPitchReference,
): number | null {
  const inspected = inspectPitchSpace(space);
  if (!inspected.ok || !inspected.value.supportsStandardKeyboard) return null;
  return originMidiNote(space, reference);
}

export function pitchFromMidi(
  space: MusicalSpace,
  note: MidiNote,
  reference: MidiPitchReference,
  projection: RepresentativeProjection,
): Result<LatticePitch, MidiPitchMappingError> {
  if (!Number.isInteger(note) || note < 0 || note > MIDI_NOTE_MAX) {
    return err(
      mappingError('OutOfMidiRange', 'MIDI ノートが 0..127 の範囲外です。'),
    );
  }
  const originNote = mappingOriginMidiNote(space, reference);
  if (originNote === null) {
    return err(
      mappingError(
        'UnsupportedTuning',
        '音律または基準音は標準鍵盤に対応しません。',
      ),
    );
  }
  const step = note - originNote;
  if (!Number.isSafeInteger(step)) {
    return err(
      mappingError('OutOfMidiRange', 'MIDI 音高差が安全な整数の範囲外です。'),
    );
  }
  const represented = representGridStep(space, step, projection);
  if (!represented.ok) return represented;
  return represented;
}

export function pitchToMidi(
  space: MusicalSpace,
  pitch: LatticePitch,
  reference: MidiPitchReference,
): Result<MidiNote, MidiPitchMappingError> {
  if (pitch.basisId !== space.basis.id) {
    return err(
      mappingError('BasisMismatch', '音高と音律の基底 ID が一致しません。'),
    );
  }
  const originNote = mappingOriginMidiNote(space, reference);
  if (originNote === null || space.tuning.kind !== 'equal-step') {
    return err(
      mappingError(
        'UnsupportedTuning',
        '音律または基準音は標準鍵盤に対応しません。',
      ),
    );
  }

  const { u, v } = pitch.coord;
  const [a, b] = space.tuning.generatorSteps;
  if (
    !Number.isSafeInteger(u) ||
    !Number.isSafeInteger(v) ||
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b)
  ) {
    return err(
      mappingError(
        'OutOfMidiRange',
        '格子座標または生成元ステップが範囲外です。',
      ),
    );
  }

  const step = BigInt(a) * BigInt(u) + BigInt(b) * BigInt(v);
  const noteNumber = BigInt(originNote) + step;
  if (noteNumber < 0n || noteNumber > 127n) {
    return err(
      mappingError('OutOfMidiRange', '音高が MIDI の 0..127 の範囲外です。'),
    );
  }
  const note = makeMidiNote(Number(noteNumber));
  if (!note.ok) {
    return err(
      mappingError('OutOfMidiRange', '音高が MIDI の 0..127 の範囲外です。'),
    );
  }
  return ok(note.value);
}
