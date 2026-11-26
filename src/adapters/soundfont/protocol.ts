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

export type SoundFontWorkletMidiMessage =
  | Readonly<{
      type: 'note-on';
      channel: number;
      note: number;
      velocity: number;
    }>
  | Readonly<{ type: 'note-off'; channel: number; note: number }>
  | Readonly<{
      type: 'control-change';
      channel: number;
      controller: number;
      value: number;
    }>
  | Readonly<{ type: 'program-change'; channel: number; program: number }>
  | Readonly<{ type: 'pitch-bend'; channel: number; value: number }>;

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
        message: SoundFontWorkletMidiMessage;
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
