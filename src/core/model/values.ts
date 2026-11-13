import type {
  AudioSeconds,
  BasisId,
  MidiNote,
  NoteId,
  Ratio,
  Result,
  RunId,
  Tick,
  TickDuration,
  TrackId,
  ValueError,
  ValueErrorCode,
  Velocity,
  VoiceId,
} from './types';

export const MIDI_NOTE_MAX = 127;
export const MIDI_CHANNEL_MAX = 15;
export const VELOCITY_MIN = 1;
export const VELOCITY_MAX = 127;
export const SMF_MAX_PPQ = 32767;

export function ok<T, E = never>(value: T): Result<T, E> {
  return Object.freeze({ ok: true, value });
}

export function err<T = never, E = never>(error: E): Result<T, E> {
  return Object.freeze({ ok: false, error });
}

function valueError(code: ValueErrorCode, message: string): ValueError {
  return Object.freeze({ code, message });
}

export function makeTick(input: number): Result<Tick, ValueError> {
  if (!Number.isSafeInteger(input) || input < 0) {
    return err(
      valueError(
        'invalid-tick',
        'tick は非負の安全な整数である必要があります。',
      ),
    );
  }

  return ok(input as Tick);
}

export function makeDuration(input: number): Result<TickDuration, ValueError> {
  if (!Number.isSafeInteger(input) || input < 1) {
    return err(
      valueError(
        'invalid-duration',
        'duration は正の安全な整数である必要があります。',
      ),
    );
  }

  return ok(input as TickDuration);
}

export function makeVelocity(input: number): Result<Velocity, ValueError> {
  if (
    !Number.isInteger(input) ||
    input < VELOCITY_MIN ||
    input > VELOCITY_MAX
  ) {
    return err(
      valueError(
        'invalid-velocity',
        'velocity は 1..127 の整数である必要があります。',
      ),
    );
  }

  return ok(input as Velocity);
}

export function makeMidiNote(input: number): Result<MidiNote, ValueError> {
  if (!Number.isInteger(input) || input < 0 || input > MIDI_NOTE_MAX) {
    return err(
      valueError(
        'invalid-midi-note',
        'MIDI note は 0..127 の整数である必要があります。',
      ),
    );
  }

  return ok(input as MidiNote);
}

export function makeNoteId(input: string): Result<NoteId, ValueError> {
  if (input.length === 0) {
    return err(valueError('empty-note-id', 'note ID は空にできません。'));
  }

  return ok(input as NoteId);
}

export function makeTrackId(input: string): Result<TrackId, ValueError> {
  if (input.length === 0) {
    return err(valueError('empty-track-id', 'track ID は空にできません。'));
  }

  return ok(input as TrackId);
}

export function makeBasisId(input: string): Result<BasisId, ValueError> {
  if (input.length === 0) {
    return err(valueError('empty-basis-id', 'basis ID は空にできません。'));
  }

  return ok(input as BasisId);
}

export function makeVoiceId(input: string): Result<VoiceId, ValueError> {
  if (input.length === 0) {
    return err(valueError('empty-voice-id', 'voice ID は空にできません。'));
  }

  return ok(input as VoiceId);
}

export function makeRunId(input: string): Result<RunId, ValueError> {
  if (input.length === 0) {
    return err(valueError('empty-run-id', 'run ID は空にできません。'));
  }

  return ok(input as RunId);
}

export function makeAudioSeconds(
  input: number,
): Result<AudioSeconds, ValueError> {
  if (!Number.isFinite(input) || input < 0) {
    return err(
      valueError(
        'invalid-audio-seconds',
        'audio seconds は有限の非負数である必要があります。',
      ),
    );
  }

  return ok(input as AudioSeconds);
}

export function greatestCommonDivisor(left: number, right: number): number {
  let a = left;
  let b = right;

  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }

  return a;
}

export function isSafeNoteEnd(start: number, duration: number): boolean {
  return Number.isSafeInteger(start + duration);
}

export function makeRatio(
  numerator: number,
  denominator: number,
): Result<Ratio, ValueError> {
  if (
    !Number.isSafeInteger(numerator) ||
    numerator < 1 ||
    !Number.isSafeInteger(denominator) ||
    denominator < 1
  ) {
    return err(
      valueError(
        'invalid-ratio',
        'ratio の分子と分母は正の安全な整数である必要があります。',
      ),
    );
  }

  const divisor = greatestCommonDivisor(numerator, denominator);
  return ok({
    numerator: numerator / divisor,
    denominator: denominator / divisor,
  });
}
