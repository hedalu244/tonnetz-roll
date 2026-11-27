import type { MidiControlOutputMessage } from '../../ports';

export type SoundFontWorkletVoice = Readonly<{
  id: string;
  channel: number;
  percussion: boolean;
  note: number;
  velocity: number;
  startsAt: number;
  endsAt: number;
  fineTuneCents: number;
}>;

export type SoundFontWorkletRequest =
  | Readonly<{ type: 'load'; bytes: ArrayBuffer; request: number }>
  | Readonly<{
      type: 'schedule';
      run: string;
      voices: readonly SoundFontWorkletVoice[];
    }>
  | Readonly<{
      type: 'send';
      run: string;
      messages: readonly Readonly<{
        at: number;
        message: MidiControlOutputMessage;
      }>[];
    }>
  | Readonly<{
      type: 'cancel-voices';
      run: string;
      ids: readonly string[];
      at: number;
    }>
  | Readonly<{ type: 'cancel-controls'; run: string; from: number }>
  | Readonly<{ type: 'cancel-run'; run: string; at: number }>
  | Readonly<{ type: 'stop-all'; at: number }>
  | Readonly<{ type: 'dispose' }>;

export type SoundFontWorkletResponse = Readonly<
  { type: 'ready'; request: number } | { type: 'load-error'; request: number }
>;
