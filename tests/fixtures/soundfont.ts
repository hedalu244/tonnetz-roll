const encoder = new TextEncoder();

function ascii(value: string): Uint8Array {
  return encoder.encode(value);
}

function u16(value: number): Uint8Array {
  return Uint8Array.of(value & 0xff, (value >>> 8) & 0xff);
}

function u32(value: number): Uint8Array {
  return Uint8Array.of(
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  );
}

function textField(value: string, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(ascii(value).subarray(0, length));
  return bytes;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((length, part) => length + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function chunk(id: string, data: Uint8Array): Uint8Array {
  return join([
    ascii(id),
    u32(data.length),
    data,
    ...(data.length % 2 === 0 ? [] : [new Uint8Array(1)]),
  ]);
}

function list(type: string, chunks: readonly Uint8Array[]): Uint8Array {
  const data = join([ascii(type), ...chunks]);
  return chunk('LIST', data);
}

function riff(chunks: readonly Uint8Array[]): Uint8Array {
  const data = join([ascii('sfbk'), ...chunks]);
  return join([ascii('RIFF'), u32(data.length), data]);
}

function sampleWave(kind: 'sine' | 'square'): Int16Array {
  const sampleRate = 22050;
  const frequency = 440;
  const length = sampleRate;
  const samples = new Int16Array(length + 46);
  for (let index = 0; index < length; index += 1) {
    const phase = (2 * Math.PI * frequency * index) / sampleRate;
    const value =
      kind === 'sine' ? Math.sin(phase) : Math.sign(Math.sin(phase));
    samples[index] = Math.round(value * 12000);
  }
  return samples;
}

function sampleHeader(name: string, start: number, end: number): Uint8Array {
  return join([
    textField(name, 20),
    u32(start),
    u32(end),
    u32(start + 16),
    u32(end - 16),
    u32(22050),
    Uint8Array.of(69, 0),
    u16(0),
    u16(1),
  ]);
}

function record(name: string, fields: readonly Uint8Array[]): Uint8Array {
  return join([textField(name, 20), ...fields]);
}

function generator(operator: number, amount: number): Uint8Array {
  return join([u16(operator), u16(amount)]);
}

function samplePreset(
  name: string,
  program: number,
  bank: number,
  instrument: number,
): Uint8Array {
  return record(name, [
    u16(program),
    u16(bank),
    u16(instrument),
    u32(0),
    u32(0),
    u32(0),
  ]);
}

function instrument(name: string, bag: number): Uint8Array {
  return record(name, [u16(bag)]);
}

function bag(generation: number): Uint8Array {
  return join([u16(generation), u16(0)]);
}

function soundFontBytes(): Uint8Array {
  const sine = sampleWave('sine');
  const square = sampleWave('square');
  const sampleData = new Uint8Array((sine.length + square.length) * 2);
  const dataView = new DataView(sampleData.buffer);
  let sampleOffset = 0;
  for (const sample of [sine, square]) {
    for (const value of sample) {
      dataView.setInt16(sampleOffset, value, true);
      sampleOffset += 2;
    }
  }
  const sineEnd = sine.length - 46;
  const squareStart = sine.length;
  const squareEnd = squareStart + square.length - 46;
  const info = list('INFO', [
    chunk('ifil', join([u16(2), u16(1)])),
    chunk('isng', ascii('EMU8000\0')),
    chunk('INAM', ascii('Tonnetz Roll test tones\0')),
  ]);
  const sdta = list('sdta', [chunk('smpl', sampleData)]);
  const pdta = list('pdta', [
    chunk(
      'phdr',
      join([
        samplePreset('Sine', 0, 0, 0),
        samplePreset('Square', 1, 0, 1),
        samplePreset('Drums', 0, 128, 2),
        samplePreset('EOP', 0, 0, 3),
      ]),
    ),
    chunk('pbag', join([bag(0), bag(1), bag(2), bag(3)])),
    chunk('pmod', new Uint8Array(10)),
    chunk(
      'pgen',
      join([
        generator(41, 0),
        generator(41, 1),
        generator(41, 2),
        generator(0, 0),
      ]),
    ),
    chunk(
      'inst',
      join([
        instrument('Sine Instrument', 0),
        instrument('Square Instrument', 1),
        instrument('Drum Instrument', 2),
        instrument('EOI', 3),
      ]),
    ),
    chunk('ibag', join([bag(0), bag(2), bag(4), bag(6)])),
    chunk('imod', new Uint8Array(10)),
    chunk(
      'igen',
      join([
        generator(54, 1),
        generator(53, 0),
        generator(54, 1),
        generator(53, 1),
        generator(54, 1),
        generator(53, 0),
        generator(0, 0),
      ]),
    ),
    chunk(
      'shdr',
      join([
        sampleHeader('sine', 0, sineEnd),
        sampleHeader('square', squareStart, squareEnd),
        sampleHeader('EOS', squareEnd, squareEnd),
      ]),
    ),
  ]);
  return riff([info, sdta, pdta]);
}

export const soundfontFixture = soundFontBytes();

export function soundfontFixtureCopy(): Uint8Array {
  return soundfontFixture.slice();
}
