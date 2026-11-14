import { commitEdit } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import { isValidScale } from '../core/model';
import type {
  MeterPoint,
  ScaleDefinition,
  ScalePoint,
  TempoPoint,
  Tick,
} from '../core/model';
import {
  lastChangePointAtOrBefore,
  meterAt,
  scaleAt,
  tempoAt,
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

  function setTempoAtHead(bpm: number): void {
    if (context.isGestureActive()) return;
    if (!validTempoBpm(bpm)) return;
    const currentBpm =
      60_000_000 /
      tempoAt(
        context.state.editor.project,
        context.state.editor.session.editHead,
        context.initial.timelineDefaults,
      ).microsecondsPerQuarter;
    if (currentBpm === bpm) return;
    const previous = lastChangePointAtOrBefore(
      context.state.editor.project.tempoMap,
      context.state.editor.session.editHead,
    );
    const point: TempoPoint = Object.freeze({
      at: previous?.at ?? (0 as Tick),
      microsecondsPerQuarter: 60_000_000 / bpm,
    });
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withTempoPoint(context.state.editor.project.tempoMap, point),
    });
  }

  function deleteTempoAtHead(): void {
    if (context.isGestureActive()) return;
    const point = lastChangePointAtOrBefore(
      context.state.editor.project.tempoMap,
      context.state.editor.session.editHead,
    );
    if (point === undefined) return;
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withoutTempoPoint(
        context.state.editor.project.tempoMap,
        point.at,
      ),
    });
  }

  function setMeterAtHead(numerator: number, denominator: number): void {
    if (context.isGestureActive()) return;
    if (!validMeter(numerator, denominator)) return;
    const at =
      lastChangePointAtOrBefore(
        context.state.editor.project.meterMap,
        context.state.editor.session.editHead,
      )?.at ?? (0 as Tick);
    const current = meterAt(
      context.state.editor.project,
      at,
      context.initial.timelineDefaults,
    );
    if (current.numerator === numerator && current.denominator === denominator)
      return;
    const point: MeterPoint = Object.freeze({ at, numerator, denominator });
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withMeterPoint(context.state.editor.project.meterMap, point),
    });
  }

  function deleteMeterAtHead(): void {
    if (context.isGestureActive()) return;
    const point = lastChangePointAtOrBefore(
      context.state.editor.project.meterMap,
      context.state.editor.session.editHead,
    );
    if (point === undefined) return;
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withoutMeterPoint(
        context.state.editor.project.meterMap,
        point.at,
      ),
    });
  }

  function addTempoPointAtHead(bpm: number): void {
    if (context.isGestureActive()) return;
    if (!validTempoBpm(bpm)) return;
    const at = context.state.editor.session.editHead;
    if (context.state.editor.project.tempoMap.some((point) => point.at === at))
      return;
    const point: TempoPoint = Object.freeze({
      at,
      microsecondsPerQuarter: 60_000_000 / bpm,
    });
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withTempoPoint(context.state.editor.project.tempoMap, point),
    });
  }

  function addMeterPointAtHead(numerator: number, denominator: number): void {
    if (context.isGestureActive()) return;
    if (!validMeter(numerator, denominator)) return;
    const at = context.state.editor.session.editHead;
    if (context.state.editor.project.meterMap.some((point) => point.at === at))
      return;
    const point: MeterPoint = Object.freeze({ at, numerator, denominator });
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withMeterPoint(context.state.editor.project.meterMap, point),
    });
  }

  function setScaleAtHead(scale: unknown): void {
    if (context.isGestureActive()) return;
    if (!validScale(scale)) return;
    const at =
      lastChangePointAtOrBefore(
        context.state.editor.project.scaleMap,
        context.state.editor.session.editHead,
      )?.at ?? (0 as Tick);
    const current = scaleAt(
      context.state.editor.project,
      at,
      context.initial.timelineDefaults,
    );
    if (!current.ok) {
      context.addNotice(current.error.message);
      return;
    }
    if (
      current.value.fifths === scale.fifths &&
      current.value.mode === scale.mode
    )
      return;
    const point: ScalePoint = Object.freeze({
      at,
      scale: Object.freeze({ fifths: scale.fifths, mode: scale.mode }),
    });
    commitTimeMap({
      type: 'set-scale-map',
      scaleMap: withScalePoint(context.state.editor.project.scaleMap, point),
    });
  }

  function deleteScaleAtHead(): void {
    if (context.isGestureActive()) return;
    const point = lastChangePointAtOrBefore(
      context.state.editor.project.scaleMap,
      context.state.editor.session.editHead,
    );
    if (point === undefined) return;
    commitTimeMap({
      type: 'set-scale-map',
      scaleMap: withoutScalePoint(
        context.state.editor.project.scaleMap,
        point.at,
      ),
    });
  }

  function addScalePointAtHead(scale: ScaleDefinition): void {
    if (context.isGestureActive()) return;
    if (!validScale(scale)) return;
    const at = context.state.editor.session.editHead;
    if (context.state.editor.project.scaleMap.some((point) => point.at === at))
      return;
    const point: ScalePoint = Object.freeze({
      at,
      scale: Object.freeze({
        fifths: scale.fifths,
        mode: scale.mode,
      }),
    });
    commitTimeMap({
      type: 'set-scale-map',
      scaleMap: withScalePoint(context.state.editor.project.scaleMap, point),
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-tempo-at-head':
        setTempoAtHead(intent.bpm);
        return true;
      case 'delete-tempo-at-head':
        deleteTempoAtHead();
        return true;
      case 'add-tempo-point-at-head':
        addTempoPointAtHead(intent.bpm);
        return true;
      case 'set-meter-at-head':
        setMeterAtHead(intent.numerator, intent.denominator);
        return true;
      case 'delete-meter-at-head':
        deleteMeterAtHead();
        return true;
      case 'add-meter-point-at-head':
        addMeterPointAtHead(intent.numerator, intent.denominator);
        return true;
      case 'set-scale-at-head':
        setScaleAtHead(intent.scale);
        return true;
      case 'delete-scale-at-head':
        deleteScaleAtHead();
        return true;
      case 'add-scale-point-at-head':
        addScalePointAtHead(intent.scale);
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({ handleIntent });
}
