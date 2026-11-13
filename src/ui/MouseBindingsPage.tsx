import { useEffect, useRef, useState } from 'react';
import type {
  GestureModifierEffect,
  GestureModifierScope,
  MousePreferences,
  PointerAction,
  PointerContext,
} from '../application/config';
import {
  allowedGestureScopes,
  inspectMouseBindings,
  normalizeGestureModifierBindings,
  normalizePointerBindings,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { RestoreConfirmDialog } from './RestoreConfirmDialog';
import { mayRestoreChildFocus } from './dialogFocus';
import {
  CONTEXTS,
  SCOPES,
  gestureEffectLabel,
  gestureRowLabel,
  pointerActionLabel,
  pointerRowLabel,
} from './mouseBindingLabels';
import { mergeAssignmentRows } from './mouseBindingRows';
import { initialPointerInputChoice } from './mouseBindingEditorOptions';
import { bindingEntriesWithoutSource } from './mouseBindingEdits';
import type {
  GestureBindingEditorInitial,
  MouseBindingEditorState,
  MouseBindingFocus,
  MouseBindingPatch,
  PointerBindingEditorInitial,
} from './mouseBindingEditorState';
import { PointerBindingEditor } from './PointerBindingEditor';
import { GestureBindingEditor } from './GestureBindingEditor';
import { PointerBindingDeleteDialog } from './PointerBindingDeleteDialog';
import { GestureBindingDeleteDialog } from './GestureBindingDeleteDialog';
import {
  GestureAssignmentTables,
  PointerAssignmentTables,
  PressCancellationList,
} from './MouseBindingTables';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  onIntent: (intent: EditorIntent) => void;
}>;

export function MouseBindingsPage({ mouse, defaultMouse, onIntent }: Props) {
  const page = useRef<HTMLDivElement>(null);
  const childDialog = useRef<HTMLDialogElement>(null);
  const childOpener = useRef<HTMLElement | null>(null);
  const replacementFocusRow = useRef<MouseBindingFocus | null>(null);
  const replacementFocusScheduled = useRef(false);
  const pointerList = useRef<HTMLDivElement>(null);
  const restoreBindingsButton = useRef<HTMLButtonElement>(null);
  const restoreGestureButton = useRef<HTMLButtonElement>(null);
  const nextEditorInstance = useRef(0);
  const [editorState, setEditorState] = useState<MouseBindingEditorState>({
    kind: 'closed',
  });

  const childDialogOpen =
    editorState.kind === 'pointer-candidate' ||
    editorState.kind === 'cancel-candidate' ||
    editorState.kind === 'gesture-candidate' ||
    editorState.kind === 'delete-pointer' ||
    editorState.kind === 'delete-gesture';
  const operationOpen = editorState.kind !== 'closed';
  const childTitle =
    editorState.kind === 'delete-pointer' ||
    editorState.kind === 'delete-gesture'
      ? '削除の競合'
      : editorState.kind === 'pointer-candidate'
        ? editorState.initial.target.kind === 'choose-operation'
          ? '操作を追加'
          : pointerActionLabel(editorState.initial.target.action)
        : editorState.kind === 'cancel-candidate'
          ? editorState.initial.target.kind === 'choose-operation'
            ? '操作を追加'
            : pointerActionLabel(editorState.initial.target.action)
          : editorState.kind === 'gesture-candidate'
            ? editorState.initial.target.kind === 'choose-effect'
              ? '効果を追加'
              : gestureEffectLabel(editorState.initial.target.effect)
            : '';

  const closeOperation = () => setEditorState({ kind: 'closed' });
  const saveChild = (patch: MouseBindingPatch, focus?: MouseBindingFocus) => {
    if (focus) {
      replacementFocusRow.current = focus;
      replacementFocusScheduled.current = true;
      childOpener.current = null;
    }
    onIntent({ type: 'update-mouse', patch });
    closeOperation();
  };

  useEffect(() => {
    const element = childDialog.current;
    if (!element) return;
    if (childDialogOpen && !element.open) {
      element.showModal();
      requestAnimationFrame(() => {
        const initialFocus =
          element.querySelector<HTMLElement>(
            '[aria-label="操作"], [aria-label="効果"]',
          ) ??
          element.querySelector<HTMLElement>(
            '.mouse-binding-input[role="group"]',
          ) ??
          element.querySelector<HTMLElement>('select, input, button');
        initialFocus?.focus();
      });
    } else if (!childDialogOpen && element.open) {
      element.close();
      requestAnimationFrame(() => {
        const parent = page.current?.closest('dialog');
        if (
          !mayRestoreChildFocus(
            parent instanceof HTMLDialogElement ? parent : null,
          )
        )
          return;
        if (childOpener.current?.isConnected) childOpener.current.focus();
        else if (!replacementFocusScheduled.current)
          pointerList.current?.focus();
        replacementFocusScheduled.current = false;
      });
    }
  }, [childDialogOpen]);

  useEffect(() => {
    const target = replacementFocusRow.current;
    if (!target) return;
    const rowSelector =
      target.kind === 'gesture'
        ? '.mouse-binding-table--gesture'
        : target.kind === 'press'
          ? '.mouse-binding-press-list'
          : '.mouse-binding-table:not(.mouse-binding-table--gesture)';
    const row = page.current?.querySelector<HTMLElement>(
      `${rowSelector} [data-binding-index="${target.index}"]`,
    );
    const button = Array.from(
      row?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).find(
      (candidate) => candidate.getAttribute('aria-label') === target.label,
    );
    button?.focus();
    replacementFocusRow.current = null;
  }, [mouse.bindings, mouse.gestureModifiers]);

  const rememberChildOpener = () => {
    childOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    replacementFocusRow.current = null;
    replacementFocusScheduled.current = false;
  };
  const openCandidate = (
    target: 'pointer' | 'gesture',
    mode: 'add' | 'replace',
    sourceIndex: number | null,
    candidateContext: PointerContext | null,
    scope: GestureModifierScope | null,
    fixedAction: PointerAction | null = null,
    fixedEffect: GestureModifierEffect | null = null,
  ) => {
    const originalPointer =
      target === 'pointer' && sourceIndex !== null
        ? mouse.bindings[sourceIndex]
        : undefined;
    const originalGesture =
      target === 'gesture' && sourceIndex !== null
        ? mouse.gestureModifiers[sourceIndex]
        : undefined;
    const originalAction = fixedAction ?? originalPointer?.action ?? null;
    const originalEffect = fixedEffect ?? originalGesture?.effect ?? null;
    rememberChildOpener();
    const instance = ++nextEditorInstance.current;
    if (target === 'pointer') {
      const isCancel = candidateContext === 'active-gesture';
      const pointerTarget = originalAction
        ? mode === 'replace' && sourceIndex !== null
          ? { kind: 'edit' as const, action: originalAction, sourceIndex }
          : { kind: 'add' as const, action: originalAction }
        : { kind: 'choose-operation' as const, selectedActionKey: '' };
      const key = originalPointer?.key;
      const commonForm = {
        button:
          originalPointer && originalPointer.trigger.kind !== 'wheel'
            ? originalPointer.trigger.button
            : null,
        modifiers: originalPointer?.modifiers ?? [],
        exact: originalPointer?.exact === true,
        selectedRemovals: new Set<number>(),
        ...(key === undefined ? {} : { key }),
      };
      if (isCancel) {
        const initial: PointerBindingEditorInitial = {
          kind: 'cancel-candidate',
          target: pointerTarget,
          ...commonForm,
        };
        setEditorState({ kind: 'cancel-candidate', instance, initial });
        return;
      }
      const initial: PointerBindingEditorInitial = {
        kind: 'candidate',
        target: pointerTarget,
        inputChoice: initialPointerInputChoice(
          originalPointer,
          candidateContext,
        ),
        selectedContexts:
          originalPointer?.contexts ??
          (candidateContext ? [candidateContext] : []),
        ...commonForm,
      };
      setEditorState({ kind: 'pointer-candidate', instance, initial });
      return;
    }
    const gestureTarget = originalEffect
      ? mode === 'replace' && sourceIndex !== null
        ? { kind: 'edit' as const, effect: originalEffect, sourceIndex }
        : { kind: 'add' as const, effect: originalEffect }
      : { kind: 'choose-effect' as const, selectedEffectKey: '' };
    const key = originalGesture?.key;
    const initial: GestureBindingEditorInitial = {
      target: gestureTarget,
      modifiers: originalGesture?.modifiers ?? [],
      selectedScopes:
        originalGesture?.scopes ??
        (scope
          ? [scope]
          : originalEffect && allowedGestureScopes(originalEffect).length === 1
            ? allowedGestureScopes(originalEffect)
            : []),
      ...(key === undefined ? {} : { key }),
    };
    setEditorState({ kind: 'gesture-candidate', instance, initial });
  };

  const deletePointer = (sourceIndex: number) => {
    const remaining = bindingEntriesWithoutSource(mouse.bindings, sourceIndex);
    const inspection = inspectMouseBindings(
      remaining.map(({ binding }) => binding),
      mouse.gestureModifiers,
    );
    if (!inspection.conflicts.length) {
      onIntent({
        type: 'update-mouse',
        patch: { bindings: remaining.map(({ binding }) => binding) },
      });
      return;
    }
    rememberChildOpener();
    setEditorState({
      kind: 'delete-pointer',
      instance: ++nextEditorInstance.current,
      remaining,
    });
  };
  const deleteGesture = (sourceIndex: number) => {
    const remaining = bindingEntriesWithoutSource(
      mouse.gestureModifiers,
      sourceIndex,
    );
    const inspection = inspectMouseBindings(
      mouse.bindings,
      remaining.map(({ binding }) => binding),
    );
    if (!inspection.conflicts.length) {
      onIntent({
        type: 'update-mouse',
        patch: {
          gestureModifiers: remaining.map(({ binding }) => binding),
        },
      });
      return;
    }
    rememberChildOpener();
    setEditorState({
      kind: 'delete-gesture',
      instance: ++nextEditorInstance.current,
      remaining,
    });
  };

  const integrateAssignment = (
    target: 'pointer' | 'gesture',
    sourceIndex: number,
    previousSourceIndex: number,
  ) => {
    if (target === 'pointer') {
      const result = mergeAssignmentRows(
        mouse.bindings,
        sourceIndex,
        previousSourceIndex,
        (binding) => binding.contexts,
        CONTEXTS.map(({ value }) => value),
        (previous, contexts) => ({ ...previous, contexts }),
      );
      if (!result) return;
      replacementFocusRow.current = {
        kind: result.merged.trigger.kind === 'press' ? 'press' : 'pointer',
        index: result.targetIndex,
        label: `${pointerRowLabel(result.merged)}を編集`,
      };
      onIntent({
        type: 'update-mouse',
        patch: { bindings: result.rows },
      });
      return;
    }
    const result = mergeAssignmentRows(
      mouse.gestureModifiers,
      sourceIndex,
      previousSourceIndex,
      (binding) => binding.scopes,
      SCOPES.map(({ value }) => value),
      (previous, scopes) => ({ ...previous, scopes }),
    );
    if (!result) return;
    replacementFocusRow.current = {
      kind: 'gesture',
      index: result.targetIndex,
      label: `${gestureRowLabel(result.merged)}を編集`,
    };
    onIntent({
      type: 'update-mouse',
      patch: { gestureModifiers: result.rows },
    });
  };

  const pointerDefaultsAreCurrent =
    JSON.stringify(normalizePointerBindings(mouse.bindings)) ===
    JSON.stringify(normalizePointerBindings(defaultMouse.bindings));
  const gestureDefaultsAreCurrent =
    JSON.stringify(normalizeGestureModifierBindings(mouse.gestureModifiers)) ===
    JSON.stringify(
      normalizeGestureModifierBindings(defaultMouse.gestureModifiers),
    );

  return (
    <div ref={page} className="mouse-bindings-page">
      <section className="operation-settings-section">
        <h3>開始割当</h3>
        <p className="operation-settings-row-description">
          印のある場所で、その入力が操作を始めます。
        </p>
        <div ref={pointerList} className="mouse-binding-lists" tabIndex={-1}>
          <PointerAssignmentTables
            bindings={mouse.bindings}
            operationOpen={operationOpen}
            onOpenCandidate={openCandidate}
            onDelete={deletePointer}
            onIntegrate={integrateAssignment}
          />
        </div>
        <footer className="mouse-binding-section-actions">
          <button
            type="button"
            disabled={operationOpen}
            aria-label="開始割当に操作を追加"
            onClick={() => openCandidate('pointer', 'add', null, null, null)}
          >
            操作を追加
          </button>
        </footer>
        <PressCancellationList
          bindings={mouse.bindings}
          operationOpen={operationOpen}
          onOpenCandidate={openCandidate}
          onDelete={deletePointer}
          onIntegrate={integrateAssignment}
        />
        <button
          ref={restoreBindingsButton}
          className="mouse-binding-restore"
          type="button"
          disabled={operationOpen || pointerDefaultsAreCurrent}
          aria-label="開始割当を既定に戻す"
          onClick={() => setEditorState({ kind: 'restore-pointer' })}
        >
          既定に戻す
        </button>
      </section>
      <section className="operation-settings-section">
        <h3>操作中の補助割当</h3>
        <p className="operation-settings-row-description">
          ジェスチャ中に補助キーを押すと、選んだ効果を一時的に適用します。印のある操作の間だけ働きます。
        </p>
        <div className="mouse-binding-lists">
          <GestureAssignmentTables
            bindings={mouse.gestureModifiers}
            operationOpen={operationOpen}
            onOpenCandidate={openCandidate}
            onDelete={deleteGesture}
            onIntegrate={integrateAssignment}
          />
        </div>
        <footer className="mouse-binding-section-actions">
          <button
            type="button"
            disabled={operationOpen}
            aria-label="補助割当に効果を追加"
            onClick={() => openCandidate('gesture', 'add', null, null, null)}
          >
            効果を追加
          </button>
        </footer>
        <button
          ref={restoreGestureButton}
          className="mouse-binding-restore"
          type="button"
          disabled={operationOpen || gestureDefaultsAreCurrent}
          aria-label="補助割当を既定に戻す"
          onClick={() => setEditorState({ kind: 'restore-gesture' })}
        >
          既定に戻す
        </button>
      </section>
      <dialog
        ref={childDialog}
        className="operation-settings-child-dialog mouse-binding-child-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={childTitle}
        onKeyDownCapture={(event) => {
          if (event.key === 'Escape') event.preventDefault();
        }}
        onCancel={(event) => {
          event.preventDefault();
          closeOperation();
        }}
        onClick={(event) => {
          if (event.target === childDialog.current) event.preventDefault();
        }}
      >
        {(editorState.kind === 'pointer-candidate' ||
          editorState.kind === 'cancel-candidate') && (
          <>
            <h2>{childTitle}</h2>
            <PointerBindingEditor
              key={editorState.instance}
              mouse={mouse}
              initial={editorState.initial}
              onSave={saveChild}
              onClose={closeOperation}
            />
          </>
        )}
        {editorState.kind === 'gesture-candidate' && (
          <>
            <h2>{childTitle}</h2>
            <GestureBindingEditor
              key={editorState.instance}
              mouse={mouse}
              initial={editorState.initial}
              onSave={saveChild}
              onClose={closeOperation}
            />
          </>
        )}
        {editorState.kind === 'delete-pointer' && (
          <PointerBindingDeleteDialog
            key={editorState.instance}
            mouse={mouse}
            remaining={editorState.remaining}
            onSave={saveChild}
            onClose={closeOperation}
          />
        )}
        {editorState.kind === 'delete-gesture' && (
          <GestureBindingDeleteDialog
            key={editorState.instance}
            mouse={mouse}
            remaining={editorState.remaining}
            onSave={saveChild}
            onClose={closeOperation}
          />
        )}
      </dialog>
      <RestoreConfirmDialog
        open={editorState.kind === 'restore-pointer'}
        title="開始割当を既定に戻す"
        message="場所と操作中の取消を含む、すべての開始割当を既定に戻します。キー割当・補助割当・編集動作・視点操作は変わりません。"
        opener={restoreBindingsButton}
        onConfirm={() =>
          onIntent({
            type: 'update-mouse',
            patch: { bindings: defaultMouse.bindings },
          })
        }
        onClose={closeOperation}
      />
      <RestoreConfirmDialog
        open={editorState.kind === 'restore-gesture'}
        title="補助割当を既定に戻す"
        message="すべての補助割当を既定に戻します。キー割当・開始割当・編集動作・視点操作は変わりません。"
        opener={restoreGestureButton}
        onConfirm={() =>
          onIntent({
            type: 'update-mouse',
            patch: { gestureModifiers: defaultMouse.gestureModifiers },
          })
        }
        onClose={closeOperation}
      />
    </div>
  );
}
