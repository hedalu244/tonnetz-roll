import { commitEdit } from '../application/editor';
import type {
  EditorIntent,
  TimelinePointValue,
} from '../application/interaction';
import { isValidScale } from '../core/model';
import type {
  MeterPoint,
  ScaleDefinition,
  ScalePoint,
  TempoPoint,
} from '../core/model';
import {
  withMeterPoint,
  withScalePoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutScalePoint,
  withoutTempoPoint,
} from '../core/timeline';
import type { EditorRuntimeContext } from './context';

export function createTimeMap(
  context: EditorRuntimeContext,
): Readonly<{ handleIntent(intent: EditorIntent): boolean }> {
  function commitTimeMap(command: Parameters<typeof commitEdit>[1]): void {
    const result = commitEdit(context.state.editor, command, {});
    if (!result.ok) {
      context.addNotice(result.error.message);
      return;
    }
    context.state.editor = result.value;
  }

  function validAt(at: number): boolean {
    if (!Number.isSafeInteger(at) || at < 0) {
      context.addNotice('変化点の位置が不正です。');
      return false;
    }
    return true;
  }

  function validTempoBpm(bpm: number): boolean {
    if (
      !Number.isFinite(bpm) ||
      bpm < context.initial.interaction.minTempoBpm ||
      bpm > context.initial.interaction.maxTempoBpm
    ) {
      context.addNotice(
        `テンポは ${context.initial.interaction.minTempoBpm}〜${context.initial.interaction.maxTempoBpm} BPM の範囲で入力してください。`,
      );
      return false;
    }
    return true;
  }

  function validMeter(numerator: number, denominator: number): boolean {
    if (
      !Number.isInteger(numerator) ||
      numerator < 1 ||
      numerator > context.initial.interaction.maxMeterNumerator ||
      !context.initial.interaction.meterDenominators.includes(denominator)
    ) {
      context.addNotice('拍子の値が範囲外です。');
      return false;
    }
    return true;
  }

  function validScale(scale: unknown): scale is ScaleDefinition {
    if (!isValidScale(scale)) {
      context.addNotice('調号の値が不正です。');
      return false;
    }
    return true;
  }

  function setTimelinePoint(at: number, value: TimelinePointValue): void {
    if (context.isGestureActive() || !validAt(at)) return;
    const project = context.state.editor.project;
    switch (value.lane) {
      case 'tempo': {
        if (!validTempoBpm(value.bpm)) return;
        const current = project.tempoMap.find((point) => point.at === at);
        if (
          current !== undefined &&
          60_000_000 / current.microsecondsPerQuarter === value.bpm
        )
          return;
        const point: TempoPoint = Object.freeze({
          at: at as TempoPoint['at'],
          microsecondsPerQuarter: 60_000_000 / value.bpm,
        });
        commitTimeMap({
          type: 'set-tempo-map',
          tempoMap: withTempoPoint(project.tempoMap, point),
        });
        return;
      }
      case 'meter': {
        if (!validMeter(value.numerator, value.denominator)) return;
        const current = project.meterMap.find((point) => point.at === at);
        if (
          current !== undefined &&
          current.numerator === value.numerator &&
          current.denominator === value.denominator
        )
          return;
        const point: MeterPoint = Object.freeze({
          at: at as MeterPoint['at'],
          numerator: value.numerator,
          denominator: value.denominator,
        });
        commitTimeMap({
          type: 'set-meter-map',
          meterMap: withMeterPoint(project.meterMap, point),
        });
        return;
      }
      case 'scale': {
        if (!validScale(value.scale)) return;
        const current = project.scaleMap.find((point) => point.at === at);
        if (
          current !== undefined &&
          current.scale.fifths === value.scale.fifths &&
          current.scale.mode === value.scale.mode
        )
          return;
        const point: ScalePoint = Object.freeze({
          at: at as ScalePoint['at'],
          scale: Object.freeze({
            fifths: value.scale.fifths,
            mode: value.scale.mode,
          }),
        });
        commitTimeMap({
          type: 'set-scale-map',
          scaleMap: withScalePoint(project.scaleMap, point),
        });
        return;
      }
    }
  }

  function deleteTimelinePoint(
    lane: 'tempo' | 'meter' | 'scale',
    at: number,
  ): void {
    if (context.isGestureActive() || !validAt(at)) return;
    const project = context.state.editor.project;
    switch (lane) {
      case 'tempo':
        if (!project.tempoMap.some((point) => point.at === at)) return;
        commitTimeMap({
          type: 'set-tempo-map',
          tempoMap: withoutTempoPoint(project.tempoMap, at as TempoPoint['at']),
        });
        return;
      case 'meter':
        if (!project.meterMap.some((point) => point.at === at)) return;
        commitTimeMap({
          type: 'set-meter-map',
          meterMap: withoutMeterPoint(project.meterMap, at as MeterPoint['at']),
        });
        return;
      case 'scale':
        if (!project.scaleMap.some((point) => point.at === at)) return;
        commitTimeMap({
          type: 'set-scale-map',
          scaleMap: withoutScalePoint(project.scaleMap, at as ScalePoint['at']),
        });
        return;
    }
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-timeline-point':
        setTimelinePoint(intent.at, intent.value);
        return true;
      case 'delete-timeline-point':
        deleteTimelinePoint(intent.lane, intent.at);
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({ handleIntent });
}
