import { commitEdit, hasTimelinePoint } from '../application/editor';
import type { EditCommand } from '../core/edit';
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
  Tick,
} from '../core/model';
import type { TimelineLane, TimelinePointRef } from '../application/editor';
import {
  withMeterPoint,
  withScalePoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutScalePoint,
  withoutTempoPoint,
} from '../core/timeline';
import type { EditorRuntimeContext } from './context';

function withoutSelection<T extends Pick<TimelinePointRef, 'at'>>(
  lane: TimelineLane,
  points: readonly T[],
  selection: readonly TimelinePointRef[],
): readonly T[] {
  const selectedTicks = new Set(
    selection.filter((point) => point.lane === lane).map(({ at }) => at),
  );
  return points.filter(({ at }) => !selectedTicks.has(at));
}

export function createTimeMap(
  context: EditorRuntimeContext,
  moveTimelinePointHead: (at: Tick) => void,
): Readonly<{
  deleteSelection(): boolean;
  handleIntent(intent: EditorIntent): boolean;
}> {
  function commitTimeMap(command: Parameters<typeof commitEdit>[1]): boolean {
    const result = commitEdit(context.state.editor, command, {});
    if (!result.ok) {
      context.addNotice(result.error.message);
      return false;
    }
    context.state.editor = result.value;
    return true;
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

  function updateTimelinePoint(
    at: number,
    value: TimelinePointValue,
    mode: 'add' | 'set',
  ): boolean {
    if (context.isGestureActive() || !validAt(at)) return false;
    const project = context.state.editor.project;
    switch (value.lane) {
      case 'tempo': {
        if (!validTempoBpm(value.bpm)) return false;
        const current = project.tempoMap.find((point) => point.at === at);
        if (mode === 'add' && current !== undefined) return false;
        if (
          mode === 'set' &&
          (current === undefined ||
            60_000_000 / current.microsecondsPerQuarter === value.bpm)
        )
          return false;
        const point: TempoPoint = Object.freeze({
          at: at as TempoPoint['at'],
          microsecondsPerQuarter: 60_000_000 / value.bpm,
        });
        return commitTimeMap({
          type: 'set-tempo-map',
          tempoMap: withTempoPoint(project.tempoMap, point),
        });
      }
      case 'meter': {
        if (!validMeter(value.numerator, value.denominator)) return false;
        const current = project.meterMap.find((point) => point.at === at);
        if (mode === 'add' && current !== undefined) return false;
        if (
          mode === 'set' &&
          (current === undefined ||
            (current.numerator === value.numerator &&
              current.denominator === value.denominator))
        )
          return false;
        const point: MeterPoint = Object.freeze({
          at: at as MeterPoint['at'],
          numerator: value.numerator,
          denominator: value.denominator,
        });
        return commitTimeMap({
          type: 'set-meter-map',
          meterMap: withMeterPoint(project.meterMap, point),
        });
      }
      case 'scale': {
        if (!validScale(value.scale)) return false;
        const current = project.scaleMap.find((point) => point.at === at);
        if (mode === 'add' && current !== undefined) return false;
        if (
          mode === 'set' &&
          (current === undefined ||
            (current.scale.fifths === value.scale.fifths &&
              current.scale.mode === value.scale.mode))
        )
          return false;
        const point: ScalePoint = Object.freeze({
          at: at as ScalePoint['at'],
          scale: Object.freeze({
            fifths: value.scale.fifths,
            mode: value.scale.mode,
          }),
        });
        return commitTimeMap({
          type: 'set-scale-map',
          scaleMap: withScalePoint(project.scaleMap, point),
        });
      }
    }
  }

  function deleteTimelinePoint(lane: TimelineLane, at: number): void {
    if (context.isGestureActive() || !validAt(at)) return;
    const project = context.state.editor.project;
    switch (lane) {
      case 'tempo':
        if (!hasTimelinePoint(project, lane, at as TempoPoint['at'])) return;
        commitTimeMap({
          type: 'set-tempo-map',
          tempoMap: withoutTempoPoint(project.tempoMap, at as TempoPoint['at']),
        });
        return;
      case 'meter':
        if (!hasTimelinePoint(project, lane, at as MeterPoint['at'])) return;
        commitTimeMap({
          type: 'set-meter-map',
          meterMap: withoutMeterPoint(project.meterMap, at as MeterPoint['at']),
        });
        return;
      case 'scale':
        if (!hasTimelinePoint(project, lane, at as ScalePoint['at'])) return;
        commitTimeMap({
          type: 'set-scale-map',
          scaleMap: withoutScalePoint(project.scaleMap, at as ScalePoint['at']),
        });
        return;
    }
  }

  function deleteSelection(): boolean {
    const selection = context.state.editor.session.timelineSelection;
    if (selection.length === 0 || context.isGestureActive()) return false;
    const project = context.state.editor.project;
    const commands: Extract<
      EditCommand,
      { type: 'compound' }
    >['commands'][number][] = [];
    const tempoMap = withoutSelection('tempo', project.tempoMap, selection);
    if (tempoMap.length !== project.tempoMap.length)
      commands.push({ type: 'set-tempo-map', tempoMap });
    const meterMap = withoutSelection('meter', project.meterMap, selection);
    if (meterMap.length !== project.meterMap.length)
      commands.push({ type: 'set-meter-map', meterMap });
    const scaleMap = withoutSelection('scale', project.scaleMap, selection);
    if (scaleMap.length !== project.scaleMap.length)
      commands.push({ type: 'set-scale-map', scaleMap });
    if (commands.length === 0) return false;
    return commitTimeMap({
      type: 'compound',
      commands: Object.freeze(commands),
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'add-timeline-point':
        if (updateTimelinePoint(intent.at, intent.value, 'add')) {
          context.state.timelineEditor = null;
          context.updateSession({
            timelineSelection: Object.freeze([
              Object.freeze({ lane: intent.value.lane, at: intent.at }),
            ]),
          });
          moveTimelinePointHead(intent.at);
        }
        return true;
      case 'set-timeline-point':
        updateTimelinePoint(intent.at, intent.value, 'set');
        return true;
      case 'delete-timeline-point':
        deleteTimelinePoint(intent.lane, intent.at);
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({ deleteSelection, handleIntent });
}
