export type BarBeat = Readonly<{
  bar: number;
  beat: number;
  tickInBeat: number;
}>;

export type TimeGridLine = Readonly<{
  tick: number;
  kind: 'bar' | 'beat';
  bar: number;
  beat: number;
}>;
