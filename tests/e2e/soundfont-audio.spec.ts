import { expect, test } from '@playwright/test';
import type { MidiControlOutputMessage } from '../../src/ports';
import { soundfontFixtureCopy } from '../fixtures/soundfont';

type AudioMetrics = Readonly<{
  loaded: boolean;
  rejected: boolean;
  audible: number;
  quiet: number;
  frequencyBeforeBend: number;
  frequencyAfterBend: number;
  sineHarmonicEnergy: number;
  squareAudible: number;
  squareHarmonicEnergy: number;
  percussionAudible: number;
  sustainHeldAudible: number;
  otherVoiceAudible: number;
  otherVoicePeakHz: number;
  otherVoiceExpectedFrequencyLevel: number;
  cancelledVoiceFrequencyLevel: number;
  silentAfterCancel: number;
  futureCancelPeak: number;
  sourceChannelReuseAudible: number;
  silentAfterStop: number;
  naturalEndAudible: number;
  silentAfterNaturalEnd: number;
}>;

test('SoundFont adapter renders loaded SF2 presets through AudioWorklet', async ({
  page,
}) => {
  await page.goto('/');
  await page.mouse.click(5, 5);
  const metrics = await page.evaluate(
    async (fixtureBytes: number[]): Promise<AudioMetrics> => {
      const loadViteModule = async <T>(url: string): Promise<T> => {
        const namespace: unknown = await import(/* @vite-ignore */ url);
        return namespace as T;
      };
      const audioModule = await loadViteModule<
        typeof import('../../src/adapters/soundfont')
      >('/src/adapters/soundfont/index.ts');
      const core = await loadViteModule<typeof import('../../src/core/model')>(
        '/src/core/model/index.ts',
      );

      const context = new AudioContext({ sampleRate: 48000 });
      const monitor = context.createGain();
      const analyser = context.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0;
      monitor.connect(analyser);
      const destination = context.destination;
      analyser.connect(destination);
      await context.resume();
      const port = audioModule.createSoundFontPort(
        () => Promise.resolve(core.ok({ context, output: monitor })),
        { loadTimeoutMs: 10000 },
      );
      const loaded = await port.load(new Uint8Array(fixtureBytes));
      if (!loaded.ok) throw new Error('test SoundFont failed to load');
      const rejected = await port.load(new Uint8Array([1, 2, 3]));

      const seconds = (value: number) => {
        const result = core.makeAudioSeconds(value);
        if (!result.ok) throw new Error('invalid audio time fixture');
        return result.value;
      };
      const run = (value: string) => {
        const result = core.makeRunId(value);
        if (!result.ok) throw new Error('invalid run fixture');
        return result.value;
      };
      const voiceId = (value: string) => {
        const result = core.makeVoiceId(value);
        if (!result.ok) throw new Error('invalid voice fixture');
        return result.value;
      };
      const velocity = (value: number) => {
        const result = core.makeVelocity(value);
        if (!result.ok) throw new Error('invalid velocity fixture');
        return result.value;
      };
      const current = () => context.currentTime;
      const send = (
        runId: ReturnType<typeof run>,
        at: number,
        message: MidiControlOutputMessage,
      ) => {
        port.send(runId, [{ at: seconds(at), message }]);
      };
      const samples = new Float32Array(analyser.fftSize);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      const rms = (): number => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        return Math.sqrt(sum / samples.length);
      };
      const peakFrequency = (): number => {
        analyser.getFloatFrequencyData(spectrum);
        let peak = 0;
        for (let index = 1; index < spectrum.length; index += 1) {
          if (spectrum[index]! > spectrum[peak]!) peak = index;
        }
        return (peak * context.sampleRate) / analyser.fftSize;
      };
      const componentAmplitude = (frequency: number): number => {
        analyser.getFloatTimeDomainData(samples);
        let real = 0;
        let imaginary = 0;
        for (let index = 0; index < samples.length; index += 1) {
          const window =
            0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (samples.length - 1));
          const phase = (2 * Math.PI * frequency * index) / context.sampleRate;
          real += samples[index]! * window * Math.cos(phase);
          imaginary -= samples[index]! * window * Math.sin(phase);
        }
        return (2 * Math.hypot(real, imaginary)) / samples.length;
      };
      const harmonicEnergy = (): number => {
        const fundamental = componentAmplitude(440);
        const thirdHarmonic = componentAmplitude(1320);
        const totalEnergy = fundamental ** 2 + thirdHarmonic ** 2;
        return totalEnergy === 0 ? 0 : thirdHarmonic ** 2 / totalEnergy;
      };
      const wait = async (until: number) => {
        while (current() < until)
          await new Promise<void>((resolve) => setTimeout(resolve, 12));
      };
      const audibleRun = run('sf2-sine');
      const begin = current() + 0.2;
      send(audibleRun, begin, {
        type: 'program-change',
        channel: 0,
        program: 0,
      });
      send(audibleRun, begin, {
        type: 'control-change',
        channel: 0,
        controller: 7,
        value: 127,
      });
      send(audibleRun, begin + 0.65, {
        type: 'pitch-bend',
        channel: 0,
        value: 16383,
      });
      send(audibleRun, begin + 1.15, {
        type: 'control-change',
        channel: 0,
        controller: 7,
        value: 12,
      });
      const scheduled = port.schedule(audibleRun, [
        {
          voiceId: voiceId('sf2-sine-note'),
          frequencyHz: 440,
          velocity: velocity(110),
          startsAt: seconds(begin),
          endsAt: seconds(begin + 1.55),
          channel: 0,
          percussion: false,
        },
      ]);
      if (!scheduled.ok) throw new Error('SoundFont voice scheduling failed');
      await wait(begin + 0.45);
      const audible = rms();
      const frequencyBeforeBend = peakFrequency();
      const sineHarmonicEnergy = harmonicEnergy();
      await wait(begin + 0.95);
      const frequencyAfterBend = peakFrequency();
      await wait(begin + 1.3);
      const quiet = rms();
      port.stopAll(seconds(current()));
      await wait(current() + 0.2);
      const silentAfterStop = rms();

      const sourceA = run('sf2-source-a');
      const sourceABegin = current() + 0.15;
      send(sourceA, sourceABegin, {
        type: 'control-change',
        channel: 0,
        controller: 7,
        value: 0,
      });
      if (
        !port.schedule(sourceA, [
          {
            voiceId: voiceId('sf2-source-a-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(sourceABegin),
            endsAt: seconds(sourceABegin + 0.25),
            channel: 0,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('source A voice scheduling failed');
      await wait(sourceABegin + 0.8);
      port.cancelRun(sourceA, seconds(current()));
      await wait(current() + 0.1);

      const sourceB = run('sf2-source-b');
      const sourceBBegin = current() + 0.15;
      if (
        !port.schedule(sourceB, [
          {
            voiceId: voiceId('sf2-source-b-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(sourceBBegin),
            endsAt: seconds(sourceBBegin + 0.5),
            channel: 1,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('source B voice scheduling failed');
      await wait(sourceBBegin + 0.25);
      const sourceChannelReuseAudible = rms();
      port.stopAll(seconds(current()));

      const squareRun = run('sf2-square');
      const squareBegin = current() + 0.15;
      if (
        !port.schedule(squareRun, [
          {
            voiceId: voiceId('sf2-square-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(squareBegin),
            endsAt: seconds(squareBegin + 0.45),
            channel: 0,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('square preset scheduling failed');
      send(squareRun, squareBegin, {
        type: 'program-change',
        channel: 0,
        program: 1,
      });
      await wait(squareBegin + 0.25);
      const squareAudible = rms();
      const squareHarmonicEnergy = harmonicEnergy();
      port.stopAll(seconds(current()));

      const drumRun = run('sf2-drums');
      const drumBegin = current() + 0.15;
      send(drumRun, drumBegin, {
        type: 'program-change',
        channel: 9,
        program: 0,
      });
      if (
        !port.schedule(drumRun, [
          {
            voiceId: voiceId('sf2-drum-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(drumBegin),
            endsAt: seconds(drumBegin + 0.4),
            channel: 9,
            percussion: true,
          },
        ]).ok
      )
        throw new Error('percussion preset scheduling failed');
      await wait(drumBegin + 0.25);
      const percussionAudible = rms();
      port.stopAll(seconds(current()));
      const cancelRun = run('sf2-cancel');
      const cancelBegin = current() + 0.15;
      send(cancelRun, cancelBegin, {
        type: 'control-change',
        channel: 0,
        controller: 64,
        value: 127,
      });
      if (
        !port.schedule(cancelRun, [
          {
            voiceId: voiceId('sf2-cancel-note-a'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(cancelBegin),
            endsAt: seconds(cancelBegin + 0.4),
            channel: 0,
            percussion: false,
          },
          {
            voiceId: voiceId('sf2-cancel-note-b'),
            frequencyHz: 523.25,
            velocity: velocity(110),
            startsAt: seconds(cancelBegin),
            endsAt: seconds(cancelBegin + 0.4),
            channel: 0,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('cancel voice scheduling failed');
      await wait(cancelBegin + 0.6);
      const sustainHeldAudible = rms();
      port.cancelVoices(
        cancelRun,
        [voiceId('sf2-cancel-note-a')],
        seconds(current()),
      );
      await wait(current() + 0.25);
      const otherVoiceAudible = rms();
      const otherVoicePeakHz = peakFrequency();
      const otherVoiceExpectedFrequencyLevel = componentAmplitude(523.25);
      const cancelledVoiceFrequencyLevel = componentAmplitude(440);
      port.cancelRun(cancelRun, seconds(current()));
      await wait(current() + 1.5);
      const silentAfterCancel = rms();

      const futureRun = run('sf2-future-cancel');
      const futureBegin = current() + 0.8;
      if (
        !port.schedule(futureRun, [
          {
            voiceId: voiceId('sf2-future-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(futureBegin),
            endsAt: seconds(futureBegin + 0.5),
            channel: 0,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('future voice scheduling failed');
      port.cancelVoices(
        futureRun,
        [voiceId('sf2-future-note')],
        seconds(current()),
      );
      await wait(futureBegin + 1.5);
      const futureCancelPeak = rms();

      // チャンネル0はペダルを踏んだままなので、ノートオフで止まる別のチャンネルで鳴らす。
      const naturalEndRun = run('sf2-natural-end');
      const naturalEndBegin = current() + 0.15;
      const naturalEndAt = naturalEndBegin + 0.4;
      send(naturalEndRun, naturalEndBegin, {
        type: 'program-change',
        channel: 1,
        program: 0,
      });
      if (
        !port.schedule(naturalEndRun, [
          {
            voiceId: voiceId('sf2-natural-end-note'),
            frequencyHz: 440,
            velocity: velocity(110),
            startsAt: seconds(naturalEndBegin),
            endsAt: seconds(naturalEndAt),
            channel: 1,
            percussion: false,
          },
        ]).ok
      )
        throw new Error('natural end voice scheduling failed');
      await wait(naturalEndBegin + 0.25);
      const naturalEndAudible = rms();
      // fixtureはgen 38を持たず、既定releaseの下限1/64秒より十分長い0.2秒待つ。
      await wait(naturalEndAt + 0.2);
      const silentAfterNaturalEnd = rms();

      port.unload();
      port.dispose();
      await context.close();
      return {
        loaded: loaded.ok,
        rejected: !rejected.ok,
        audible,
        quiet,
        frequencyBeforeBend,
        frequencyAfterBend,
        sineHarmonicEnergy,
        squareAudible,
        squareHarmonicEnergy,
        percussionAudible,
        sustainHeldAudible,
        otherVoiceAudible,
        otherVoicePeakHz,
        otherVoiceExpectedFrequencyLevel,
        cancelledVoiceFrequencyLevel,
        silentAfterCancel,
        futureCancelPeak,
        sourceChannelReuseAudible,
        silentAfterStop,
        naturalEndAudible,
        silentAfterNaturalEnd,
      };
    },
    Array.from(soundfontFixtureCopy()),
  );

  expect(metrics.loaded).toBe(true);
  expect(metrics.rejected).toBe(true);
  expect(metrics.audible).toBeGreaterThan(0.0001);
  expect(metrics.frequencyBeforeBend).toBeGreaterThan(400);
  expect(metrics.frequencyAfterBend).toBeGreaterThan(
    metrics.frequencyBeforeBend * 1.04,
  );
  expect(metrics.quiet).toBeLessThan(metrics.audible * 0.6);
  expect(metrics.squareAudible).toBeGreaterThan(0.0001);
  expect(metrics.squareHarmonicEnergy).toBeGreaterThan(
    metrics.sineHarmonicEnergy * 1.5,
  );
  expect(metrics.percussionAudible).toBeGreaterThan(0.0001);
  expect(metrics.sustainHeldAudible).toBeGreaterThan(0.0001);
  expect(metrics.otherVoiceAudible).toBeGreaterThan(0.0001);
  expect(metrics.otherVoicePeakHz).toBeGreaterThan(500);
  expect(metrics.otherVoiceExpectedFrequencyLevel).toBeGreaterThan(0.001);
  expect(metrics.cancelledVoiceFrequencyLevel).toBeLessThan(
    metrics.otherVoiceExpectedFrequencyLevel * 0.1,
  );
  expect(metrics.silentAfterCancel).toBeLessThan(0.000001);
  expect(metrics.futureCancelPeak).toBeLessThan(0.000001);
  expect(metrics.sourceChannelReuseAudible).toBeGreaterThan(0.0001);
  expect(metrics.silentAfterStop).toBeLessThan(0.000001);
  expect(metrics.naturalEndAudible).toBeGreaterThan(0.0001);
  expect(metrics.silentAfterNaturalEnd).toBeLessThan(0.000001);
});
