import { z } from 'zod';
import { normalizeBindingKey } from './key-chord';

const modifier = z.enum(['ctrl', 'shift', 'alt', 'meta']);
const bindingKey = z.string().refine((key) => normalizeBindingKey(key).ok);
const context = z.enum([
  'roll-empty',
  'note-body',
  'note-left-edge',
  'note-right-edge',
  'velocity-tip',
  'velocity-background',
  'time-axis',
  'time-marker',
  'keyboard',
  'tonnetz-node',
  'track-row',
  'track-visibility',
  'track-solo',
  'active-gesture',
]);
const button = z.enum(['left', 'middle', 'right']);
const trigger = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.enum(['click', 'double-click', 'drag', 'press']),
      button,
    })
    .strict(),
  z
    .object({
      kind: z.literal('wheel'),
      source: z.enum(['x', 'y', 'y-or-x', 'xy']),
    })
    .strict(),
]);
const action = z.union([
  z
    .object({
      kind: z.enum([
        'input-note',
        'clear-selection',
        'marquee',
        'move-note',
        'resize-left',
        'resize-right',
        'delete-note',
        'velocity-drag',
        'velocity-curve',
        'head-scrub',
        'time-range',
        'loop-range',
        'loop-clear',
        'menu',
        'cancel',
        'select-track',
        'rename-track',
        'reorder-track',
        'toggle-track-visibility',
        'toggle-track-solo',
        'solo-track',
        'show-only-track',
      ]),
    })
    .strict(),
  z
    .object({
      kind: z.literal('select'),
      operation: z.enum(['replace', 'add', 'remove', 'toggle']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('pan'),
      axis: z.enum(['time', 'pitch', 'both', 'tonnetz-x']),
    })
    .strict(),
  z.union([
    z
      .object({
        kind: z.literal('zoom'),
        axis: z.enum(['time', 'pitch']),
      })
      .strict(),
    z
      .object({
        kind: z.literal('zoom'),
        axis: z.enum(['time', 'pitch']),
        inputAxis: z.enum(['x', 'y']),
      })
      .strict(),
  ]),
  z.object({ kind: z.literal('velocity-wheel'), fine: z.boolean() }).strict(),
  z
    .object({
      kind: z.literal('command'),
      command: z.enum([
        'save-project',
        'save-project-as',
        'open-project',
        'delete-selection',
        'select-all',
        'undo',
        'redo',
        'toggle-playback',
        'toggle-loop',
        'toggle-metronome',
        'toggle-snap',
        'seek-previous-grid',
        'seek-next-grid',
        'head-start',
        'head-end',
        'head-previous-bar',
        'head-next-bar',
        'fit-song',
        'toggle-edit-track-mute',
        'toggle-edit-track-solo',
        'previous-edit-track',
        'next-edit-track',
        'transpose-up',
        'transpose-down',
        'transpose-octave-up',
        'transpose-octave-down',
        'move-selection-left',
        'move-selection-right',
        'shorten-selection',
        'lengthen-selection',
        'velocity-up',
        'velocity-down',
        'velocity-up-fine',
        'velocity-down-fine',
        'quantize-selection',
        'split-at-head',
        'join-selection',
        'move-selection-to-edit-track',
        'copy',
        'cut',
        'paste',
        'duplicate',
        'cancel',
      ]),
    })
    .strict(),
]);
const binding = z
  .object({
    contexts: z.array(context).min(1),
    trigger,
    modifiers: z.array(modifier),
    key: bindingKey.optional(),
    exact: z.boolean().optional(),
    action,
  })
  .strict();
const effect = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('duplicate') }).strict(),
  z
    .object({
      kind: z.literal('axis'),
      value: z.enum(['free', 'time', 'pitch', 'dominant', 'initial']),
    })
    .strict(),
  z
    .object({ kind: z.literal('snap'), value: z.enum(['on', 'off', 'toggle']) })
    .strict(),
  z
    .object({
      kind: z.literal('selection'),
      operation: z.enum(['replace', 'add', 'remove', 'toggle']),
    })
    .strict(),
]);
const gestureBinding = z
  .object({
    scopes: z
      .array(z.enum(['input', 'move', 'resize', 'marquee', 'time-range']))
      .min(1),
    modifiers: z.array(modifier),
    key: bindingKey.optional(),
    effect,
  })
  .strict();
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
      from: z.enum(['input', 'resize', 'selection']),
    })
    .strict(),
]);
export const mouseSchema = z
  .object({
    bindings: z.array(binding),
    gestureModifiers: z.array(gestureBinding),
    editing: z
      .object({
        inputPitch: z.enum(['start', 'end']),
        inputStartSnap: z.enum(['floor', 'nearest']),
        clickLength: clickLengthSchema,
        inputDirection: z.enum(['forward', 'both']),
        inputVelocityMode: z.enum(['fixed', 'remember']),
        inputVelocity: z.number().int().min(1).max(127),
        moveSnap: z.enum(['relative', 'absolute']),
        resizeSnap: z.enum(['relative', 'absolute']),
        singleNoteResizeCrossing: z.enum(['stop', 'reverse']),
        resizeLeftEnabled: z.boolean(),
        noteEdgeHandlePx: z.number().finite().nonnegative(),
        moveAxis: z.enum(['free', 'dominant', 'initial', 'time', 'pitch']),
        selectionHit: z.enum(['intersect', 'contain', 'onset']),
        selectedNoteClick: z.enum(['collapse', 'preserve']),
        afterInputSelection: z.enum(['replace', 'add', 'preserve']),
        resizeMinimum: z.enum(['individual', 'group']),
        overlap: z.enum(['preserve', 'truncate-earlier', 'replace-existing']),
      })
      .strict(),
    navigation: z
      .object({
        scroll: responseGroup,
        pan: responseGroup,
        wheelZoom: twoAxisResponseGroup,
        dragZoom: twoAxisResponseGroup,
        timeZoomAnchor: z.enum(['pointer', 'edit-head', 'center']),
        pitchZoomAnchor: z.enum(['pointer', 'center']),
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
        followResume: z.enum(['operation', 'stop', 'manual']),
      })
      .strict(),
  })
  .strict();
export const mouseBindingsSchema = z
  .object({
    bindings: z.array(binding),
    gestureModifiers: z.array(gestureBinding),
  })
  .strict();

export const mousePatchSchema = z
  .object({
    bindings: z.array(binding).optional(),
    gestureModifiers: z.array(gestureBinding).optional(),
    editing: mouseSchema.shape.editing.partial().strict().optional(),
    navigation: z
      .object({
        scroll: z
          .object({
            time: response.partial().strict().optional(),
            pitch: response.partial().strict().optional(),
            tonnetz: response.partial().strict().optional(),
          })
          .strict()
          .optional(),
        pan: z
          .object({
            time: response.partial().strict().optional(),
            pitch: response.partial().strict().optional(),
            tonnetz: response.partial().strict().optional(),
          })
          .strict()
          .optional(),
        wheelZoom: z
          .object({
            time: response.partial().strict().optional(),
            pitch: response.partial().strict().optional(),
          })
          .strict()
          .optional(),
        dragZoom: z
          .object({
            time: response.partial().strict().optional(),
            pitch: response.partial().strict().optional(),
          })
          .strict()
          .optional(),
        timeZoomAnchor:
          mouseSchema.shape.navigation.shape.timeZoomAnchor.optional(),
        pitchZoomAnchor:
          mouseSchema.shape.navigation.shape.pitchZoomAnchor.optional(),
        autoScroll: mouseSchema.shape.navigation.shape.autoScroll
          .partial()
          .strict()
          .optional(),
        followResume:
          mouseSchema.shape.navigation.shape.followResume.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
