import {
  commitEdit,
  hasTimelinePoint,
  removeTimelinePoints,
  sameTimelinePointValue,
  timelineLaneCommand,
  timelineValueAt,
  withTimelinePointValue,
} from '../application/editor';
import type { TimelineLane, TimelinePointValue } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import { headAfterEditTick } from '../application/interaction';
import type { MousePreferences } from '../application/config';
import { isValidScale, makeTick } from '../core/model';
import type { Tick } from '../core/model';
import type { EditorRuntimeContext } from './context';
import { currentSnapPolicy } from './snap-policy';

type TimeMapDependencies = Readonly<{
  mouse(): MousePreferences;
}>;

export function createTimeMap(
  context: EditorRuntimeContext,
  dependencies: TimeMapDependencies,
): Readonly<{
  handleIntent(intent: EditorIntent): boolean;
}> {
  function commitTimeMap(
    command: Parameters<typeof commitEdit>[1],
    after: Parameters<typeof commitEdit>[2] = {},
  ): boolean {
    const result = commitEdit(context.state.editor, command, after);
    if (!result.ok) {
      context.addNotice(result.error.message);
      return false;
    }
    context.state.editor = result.value;
    return true;
  }

  function validAt(at: number): Tick | null {
    const result = makeTick(at);
    if (!result.ok) {
      context.addNotice('変化点の位置が不正です。');
      return null;
    }
    return result.value;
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

  function validScale(scale: unknown): boolean {
    if (!isValidScale(scale)) {
      context.addNotice('調号の値が不正です。');
      return false;
    }
    return true;
  }

  function validTimelinePointValue(value: TimelinePointValue): boolean {
    switch (value.lane) {
      case 'tempo':
        return validTempoBpm(value.bpm);
      case 'meter':
        return validMeter(value.numerator, value.denominator);
      case 'scale':
        return validScale(value.scale);
    }
  }

  function updateTimelinePoint(
    at: number,
    value: TimelinePointValue,
    mode: 'add' | 'set',
    after: Parameters<typeof commitEdit>[2] = {},
  ): boolean {
    if (context.isGestureActive()) return false;
    const tick = validAt(at);
    if (tick === null || !validTimelinePointValue(value)) return false;
    const project = context.state.editor.project;
    const exists = hasTimelinePoint(project, value.lane, tick);
    if (mode === 'add' && exists) return false;
    if (
      mode === 'set' &&
      (!exists ||
        sameTimelinePointValue(
          timelineValueAt(
            project,
            value.lane,
            tick,
            context.initial.timelineDefaults,
          ),
          value,
        ))
    )
      return false;
    return commitTimeMap(
      timelineLaneCommand(
        value.lane,
        withTimelinePointValue(project, tick, value),
      ),
      after,
    );
  }

  function deleteTimelinePoint(lane: TimelineLane, at: number): void {
    if (context.isGestureActive()) return;
    const tick = validAt(at);
    if (tick === null) return;
    const project = context.state.editor.project;
    if (!hasTimelinePoint(project, lane, tick)) return;
    commitTimeMap(
      timelineLaneCommand(
        lane,
        removeTimelinePoints(project, [{ lane, at: tick }]),
      ),
    );
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'add-timeline-point':
        if (
          updateTimelinePoint(intent.at, intent.value, 'add', {
            selection: Object.freeze([]),
            timelineSelection: Object.freeze([
              Object.freeze({ lane: intent.value.lane, at: intent.at }),
            ]),
            editHead: intent.at,
          })
        ) {
          context.state.timelineEditor = null;
        }
        return true;
      case 'set-timeline-point': {
        const editHead = headAfterEditTick(
          intent.at,
          dependencies.mouse().editing.headAfterEdit,
          currentSnapPolicy(context, 'nearest').grid,
          context.state.editor.session.snapEnabled,
        );
        updateTimelinePoint(intent.at, intent.value, 'set', {
          ...(editHead === null ? {} : { editHead }),
        });
        return true;
      }
      case 'delete-timeline-point':
        deleteTimelinePoint(intent.lane, intent.at);
        return true;
      default:
        return false;
    }
  }

  return Object.freeze({ handleIntent });
}
