import { commitEdit } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import type { MeterPoint, TempoPoint } from '../core/model';
import {
  barLineAtOrBefore,
  meterAt,
  tempoAt,
  withMeterPoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutTempoPoint,
} from '../core/timeline';
import type { EditorContext } from './context';

export function createTimeMap(
  context: EditorContext,
): Readonly<{ handleIntent(intent: EditorIntent): boolean }> {
  function commitTimeMap(command: Parameters<typeof commitEdit>[1]): void {
    const result = commitEdit(context.editor, command, {});
    if (!result.ok) {
      context.addNotice(result.error.message);
      return;
    }
    context.editor = result.value;
  }

  function setTempoAtHead(bpm: number): void {
    if (context.isGestureActive()) return;
    if (
      !Number.isFinite(bpm) ||
      bpm < context.initial.interaction.minTempoBpm ||
      bpm > context.initial.interaction.maxTempoBpm
    ) {
      context.addNotice(
        `テンポは ${context.initial.interaction.minTempoBpm}〜${context.initial.interaction.maxTempoBpm} BPM の範囲で入力してください。`,
      );
      return;
    }
    const currentBpm =
      60_000_000 /
      tempoAt(
        context.editor.project,
        context.editor.session.editHead,
        context.initial.timelineDefaults,
      ).microsecondsPerQuarter;
    if (currentBpm === bpm) return;
    const point: TempoPoint = Object.freeze({
      at: context.editor.session.editHead,
      microsecondsPerQuarter: 60_000_000 / bpm,
    });
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withTempoPoint(context.editor.project.tempoMap, point),
    });
  }

  function deleteTempoAtHead(): void {
    if (context.isGestureActive()) return;
    const at = context.editor.session.editHead;
    if (
      at === 0 ||
      !context.editor.project.tempoMap.some((point) => point.at === at)
    )
      return;
    commitTimeMap({
      type: 'set-tempo-map',
      tempoMap: withoutTempoPoint(context.editor.project.tempoMap, at),
    });
  }

  function setMeterAtHead(numerator: number, denominator: number): void {
    if (context.isGestureActive()) return;
    if (
      !Number.isInteger(numerator) ||
      numerator < 1 ||
      numerator > context.initial.interaction.maxMeterNumerator ||
      !context.initial.interaction.meterDenominators.includes(denominator)
    ) {
      context.addNotice('拍子の値が範囲外です。');
      return;
    }
    const at = barLineAtOrBefore(
      context.editor.project,
      context.editor.session.editHead,
      context.initial.timelineDefaults,
    );
    const current = meterAt(
      context.editor.project,
      at,
      context.initial.timelineDefaults,
    );
    if (current.numerator === numerator && current.denominator === denominator)
      return;
    const point: MeterPoint = Object.freeze({ at, numerator, denominator });
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withMeterPoint(context.editor.project.meterMap, point),
    });
  }

  function deleteMeterAtHead(): void {
    if (context.isGestureActive()) return;
    const at = barLineAtOrBefore(
      context.editor.project,
      context.editor.session.editHead,
      context.initial.timelineDefaults,
    );
    if (
      at === 0 ||
      !context.editor.project.meterMap.some((point) => point.at === at)
    )
      return;
    commitTimeMap({
      type: 'set-meter-map',
      meterMap: withoutMeterPoint(context.editor.project.meterMap, at),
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
      case 'set-meter-at-head':
        setMeterAtHead(intent.numerator, intent.denominator);
        return true;
      case 'delete-meter-at-head':
        deleteMeterAtHead();
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({ handleIntent });
}
