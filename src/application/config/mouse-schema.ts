import { z } from 'zod';
import type {
  ConfigPatch,
  GestureModifierBinding,
  MousePreferences,
  PointerBinding,
} from './config';
import {
  BUTTON_TRIGGER_KINDS,
  GESTURE_MODIFIER_AXES,
  GESTURE_MODIFIER_SCOPES,
  GESTURE_MODIFIER_SNAP_VALUES,
  MODIFIER_KEYS,
  POINTER_AFTER_INPUT_SELECTIONS,
  POINTER_BUTTONS,
  POINTER_CLICK_LENGTH_SOURCES,
  POINTER_CONTEXTS,
  POINTER_EDIT_SNAP_POLICIES,
  POINTER_FOLLOW_RESUME_POLICIES,
  POINTER_INPUT_AXES,
  POINTER_INPUT_DIRECTIONS,
  POINTER_INPUT_PITCHES,
  POINTER_INPUT_START_SNAPS,
  POINTER_INPUT_VELOCITY_MODES,
  POINTER_OVERLAP_POLICIES,
  POINTER_PAN_AXES,
  POINTER_PITCH_ZOOM_ANCHORS,
  POINTER_RESIZE_CROSSING_POLICIES,
  POINTER_RESIZE_MINIMUMS,
  POINTER_SELECTED_NOTE_CLICKS,
  POINTER_SELECTION_HITS,
  POINTER_SELECTION_OPERATIONS,
  POINTER_SIMPLE_ACTION_KINDS,
  POINTER_TIMELINE_POINT_HEAD_POLICIES,
  POINTER_TIME_ZOOM_ANCHORS,
  POINTER_ZOOM_AXES,
  SHORTCUT_COMMAND_IDS,
  WHEEL_SOURCES,
} from './config';
import { normalizeBindingKey } from './key-chord';

const modifier = z.enum(MODIFIER_KEYS);
const bindingKey = z.string().refine((key) => normalizeBindingKey(key).ok);
const context = z.enum(POINTER_CONTEXTS);
const button = z.enum(POINTER_BUTTONS);
const buttonTrigger = z
  .object({
    kind: z.enum(BUTTON_TRIGGER_KINDS),
    button,
  })
  .strict();
const wheelTrigger = z
  .object({
    kind: z.literal('wheel'),
    source: z.enum(WHEEL_SOURCES),
  })
  .strict();
const pressTrigger = z
  .object({
    kind: z.literal('press'),
    button,
  })
  .strict();
const buttonAction = z.union([
  z
    .object({
      kind: z.enum(POINTER_SIMPLE_ACTION_KINDS).exclude(['cancel']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('select'),
      operation: z.enum(POINTER_SELECTION_OPERATIONS),
    })
    .strict(),
  z
    .object({
      kind: z.literal('pan'),
      axis: z.enum(POINTER_PAN_AXES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('zoom'),
      axis: z.enum(POINTER_ZOOM_AXES),
      inputAxis: z.enum(POINTER_INPUT_AXES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('command'),
      command: z.enum(SHORTCUT_COMMAND_IDS),
    })
    .strict(),
]);
const wheelAction = z.union([
  z
    .object({
      kind: z.literal('pan'),
      axis: z.enum(POINTER_PAN_AXES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('zoom'),
      axis: z.enum(POINTER_ZOOM_AXES),
    })
    .strict(),
  z.object({ kind: z.literal('velocity-wheel'), fine: z.boolean() }).strict(),
]);
const cancelAction = z.object({ kind: z.literal('cancel') }).strict();
const bindingFields = {
  contexts: z.array(context).min(1),
  modifiers: z.array(modifier),
  key: bindingKey.exactOptional(),
  exact: z.boolean().exactOptional(),
};
const buttonBinding = z
  .object({
    ...bindingFields,
    trigger: buttonTrigger,
    action: buttonAction,
  })
  .strict();
const wheelBinding = z
  .object({
    ...bindingFields,
    trigger: wheelTrigger,
    action: wheelAction,
  })
  .strict();
const cancelBinding = z
  .object({
    ...bindingFields,
    trigger: pressTrigger,
    action: cancelAction,
  })
  .strict();
const binding = z.union([
  buttonBinding,
  wheelBinding,
  cancelBinding,
]) satisfies z.ZodType<PointerBinding>;
const effect = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('duplicate') }).strict(),
  z
    .object({
      kind: z.literal('axis'),
      value: z.enum(GESTURE_MODIFIER_AXES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('snap'),
      value: z.enum(GESTURE_MODIFIER_SNAP_VALUES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('selection'),
      operation: z.enum(POINTER_SELECTION_OPERATIONS),
    })
    .strict(),
]);
const gestureBinding = z
  .object({
    scopes: z.array(z.enum(GESTURE_MODIFIER_SCOPES)).min(1),
    modifiers: z.array(modifier),
    key: bindingKey.exactOptional(),
    effect,
  })
  .strict() satisfies z.ZodType<GestureModifierBinding>;
const response = z
  .object({ gain: z.number().finite().positive(), reverse: z.boolean() })
  .strict();
const responseGroup = z
  .object({ time: response, pitch: response, tonnetz: response })
  .strict();
const twoAxisResponseGroup = z
  .object({ time: response, pitch: response })
  .strict();
const clickLengthSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('grid') }).strict(),
  z
    .object({
      kind: z.literal('fixed'),
      beats: z
        .object({
          numerator: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
          denominator: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('remember'),
      from: z.enum(POINTER_CLICK_LENGTH_SOURCES),
    })
    .strict(),
]);
export const mouseSchema = z
  .object({
    bindings: z.array(binding),
    gestureModifiers: z.array(gestureBinding),
    editing: z
      .object({
        inputPitch: z.enum(POINTER_INPUT_PITCHES),
        inputStartSnap: z.enum(POINTER_INPUT_START_SNAPS),
        clickLength: clickLengthSchema,
        inputDirection: z.enum(POINTER_INPUT_DIRECTIONS),
        inputVelocityMode: z.enum(POINTER_INPUT_VELOCITY_MODES),
        inputVelocity: z.number().int().min(1).max(127),
        moveSnap: z.enum(POINTER_EDIT_SNAP_POLICIES),
        resizeSnap: z.enum(POINTER_EDIT_SNAP_POLICIES),
        singleNoteResizeCrossing: z.enum(POINTER_RESIZE_CROSSING_POLICIES),
        resizeLeftEnabled: z.boolean(),
        noteEdgeHandlePx: z.number().finite().nonnegative(),
        moveAxis: z.enum(GESTURE_MODIFIER_AXES),
        selectionHit: z.enum(POINTER_SELECTION_HITS),
        selectedNoteClick: z.enum(POINTER_SELECTED_NOTE_CLICKS),
        afterInputSelection: z.enum(POINTER_AFTER_INPUT_SELECTIONS),
        resizeMinimum: z.enum(POINTER_RESIZE_MINIMUMS),
        overlap: z.enum(POINTER_OVERLAP_POLICIES),
        timelinePointHead: z.enum(POINTER_TIMELINE_POINT_HEAD_POLICIES),
      })
      .strict(),
    navigation: z
      .object({
        scroll: responseGroup,
        pan: responseGroup,
        wheelZoom: twoAxisResponseGroup,
        dragZoom: twoAxisResponseGroup,
        timeZoomAnchor: z.enum(POINTER_TIME_ZOOM_ANCHORS),
        pitchZoomAnchor: z.enum(POINTER_PITCH_ZOOM_ANCHORS),
        autoScroll: z
          .object({
            input: z.boolean(),
            move: z.boolean(),
            resize: z.boolean(),
            marquee: z.boolean(),
            timeRange: z.boolean(),
            marginPx: z.number().finite().positive(),
            maxSpeedPxPerFrame: z.number().finite().positive(),
          })
          .strict(),
        followResume: z.enum(POINTER_FOLLOW_RESUME_POLICIES),
      })
      .strict(),
  })
  .strict() satisfies z.ZodType<MousePreferences>;
export const mouseBindingsSchema = z
  .object({
    bindings: z.array(binding),
    gestureModifiers: z.array(gestureBinding),
  })
  .strict() satisfies z.ZodType<
  Pick<MousePreferences, 'bindings' | 'gestureModifiers'>
>;

export const mousePatchSchema = z
  .object({
    bindings: z.array(binding).exactOptional(),
    gestureModifiers: z.array(gestureBinding).exactOptional(),
    editing: mouseSchema.shape.editing.exactPartial().strict().exactOptional(),
    navigation: z
      .object({
        scroll: z
          .object({
            time: response.exactPartial().strict().exactOptional(),
            pitch: response.exactPartial().strict().exactOptional(),
            tonnetz: response.exactPartial().strict().exactOptional(),
          })
          .strict()
          .exactOptional(),
        pan: z
          .object({
            time: response.exactPartial().strict().exactOptional(),
            pitch: response.exactPartial().strict().exactOptional(),
            tonnetz: response.exactPartial().strict().exactOptional(),
          })
          .strict()
          .exactOptional(),
        wheelZoom: z
          .object({
            time: response.exactPartial().strict().exactOptional(),
            pitch: response.exactPartial().strict().exactOptional(),
          })
          .strict()
          .exactOptional(),
        dragZoom: z
          .object({
            time: response.exactPartial().strict().exactOptional(),
            pitch: response.exactPartial().strict().exactOptional(),
          })
          .strict()
          .exactOptional(),
        timeZoomAnchor:
          mouseSchema.shape.navigation.shape.timeZoomAnchor.exactOptional(),
        pitchZoomAnchor:
          mouseSchema.shape.navigation.shape.pitchZoomAnchor.exactOptional(),
        autoScroll: mouseSchema.shape.navigation.shape.autoScroll
          .exactPartial()
          .strict()
          .exactOptional(),
        followResume:
          mouseSchema.shape.navigation.shape.followResume.exactOptional(),
      })
      .strict()
      .exactOptional(),
  })
  .strict() satisfies z.ZodType<ConfigPatch['mouse']>;
