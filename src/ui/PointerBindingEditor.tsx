import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  EditablePointerContext,
  MousePreferences,
  PointerBinding,
  PointerButton,
  PointerContext,
  PointerTrigger,
} from '../application/config';
import {
  POINTER_INPUT_AXES,
  allowedPointerContexts,
  inspectMouseBindings,
  isAllowedPointerBinding,
} from '../application/config';
import {
  groupPointerConflicts,
  planPointerConflicts,
  withoutPointerContexts,
  type PointerEntry,
} from './mouseBindingConflicts';
import {
  AssignmentTable,
  type AssignmentColumn,
  type AssignmentTableGroup,
} from './AssignmentTable';
import {
  BUTTONS,
  CONTEXTS,
  EDITABLE_POINTER_CONTEXTS,
  POINTER_CONTEXT_HEADERS,
  POINTER_TABLES,
  TRIGGER_KINDS,
  WHEEL_SOURCE_CHOICES,
  contextLabel,
  conflictReasonLabel,
  modifierLabel,
  orderByChoices,
  pointerInputLabel,
  pointerRowLabel,
} from './mouseBindingLabels';
import type { Choice } from './mouseBindingLabels';
import {
  actionGroupKey,
  pointerInputActionKey,
  samePointerBinding,
  toggleSetValue,
} from './mouseBindingRows';
import {
  allowedContextsForTrigger,
  pointerActionChoices,
  pointerActionDefinitions,
  pointerBindingFromForm,
  pointerInputChoiceValue,
  triggerOptions,
} from './mouseBindingEditorOptions';
import type {
  ActionChoice,
  PointerInputChoice,
  PointerInputOption,
} from './mouseBindingEditorOptions';
import {
  bindingEntriesWithoutSource,
  pointerRemovalChoices,
  rebuildBindingRows,
} from './mouseBindingEdits';
import { ConflictPanel } from './MouseBindingConflictPanel';
import { pointerConflictRows } from './MouseBindingConflictRows';
import { SettingRow } from './SettingControls';
import { MouseBindingInputField } from './MouseBindingInputField';
import type { CapturedChord } from './MouseBindingInputField';
import type {
  MouseBindingFocus,
  MouseBindingPatch,
  PointerBindingEditorInitial,
} from './mouseBindingEditorState';

type Props = Readonly<{
  mouse: MousePreferences;
  initial: PointerBindingEditorInitial;
  onSave: (patch: MouseBindingPatch, focus?: MouseBindingFocus) => void;
  onClose: () => void;
}>;

const CANCEL_INPUT: PointerInputChoice = { kind: 'press' };

export function PointerBindingEditor({
  mouse,
  initial,
  onSave,
  onClose,
}: Props) {
  const [form, setForm] = useState(initial);
  const contextInitializationDone = useRef(false);
  const isCancel = form.kind === 'cancel-candidate';
  const inputChoice =
    form.kind === 'candidate' ? form.inputChoice : CANCEL_INPUT;
  const selectedContexts =
    form.kind === 'candidate' ? form.selectedContexts : [];
  const selectedActionKey =
    form.target.kind === 'choose-operation'
      ? form.target.selectedActionKey
      : '';
  const sourceIndex =
    form.target.kind === 'edit' ? form.target.sourceIndex : null;
  const mode = sourceIndex === null ? 'add' : 'replace';
  const actionChoices = useMemo(() => {
    if (isCancel) return pointerActionChoices('active-gesture');
    const choices = new Map<string, ActionChoice>();
    for (const contextChoice of EDITABLE_POINTER_CONTEXTS)
      for (const choice of pointerActionChoices(contextChoice))
        if (!choices.has(choice.key)) choices.set(choice.key, choice);
    return pointerActionDefinitions().flatMap(({ key }) => {
      const choice = choices.get(key);
      return choice ? [choice] : [];
    });
  }, [isCancel]);
  const selectedAction =
    form.target.kind === 'choose-operation'
      ? actionChoices.find(({ key }) => key === selectedActionKey)?.action
      : form.target.action;

  const availableTriggerKinds = useMemo(() => {
    if (!selectedAction) return [];
    return TRIGGER_KINDS.filter(({ value: kind }) =>
      EDITABLE_POINTER_CONTEXTS.some((pointerContext) =>
        triggerOptions(pointerContext).some(
          (trigger) =>
            trigger.kind === kind &&
            allowedContextsForTrigger(selectedAction, trigger).includes(
              pointerContext,
            ),
        ),
      ),
    );
  }, [selectedAction]);
  const availableWheelSources = useMemo(() => {
    if (!selectedAction) return [];
    return WHEEL_SOURCE_CHOICES.filter(({ value }) =>
      EDITABLE_POINTER_CONTEXTS.some((pointerContext) =>
        triggerOptions(pointerContext).some(
          (trigger) =>
            trigger.kind === 'wheel' &&
            trigger.source === value &&
            allowedContextsForTrigger(selectedAction, trigger).includes(
              pointerContext,
            ),
        ),
      ),
    );
  }, [selectedAction]);
  const availableDragAxes = useMemo(() => {
    if (selectedAction?.kind !== 'zoom') return [];
    return POINTER_INPUT_AXES.filter((inputAxis) =>
      EDITABLE_POINTER_CONTEXTS.some((pointerContext) =>
        allowedPointerContexts({
          trigger: { kind: 'drag', button: form.button ?? 'left' },
          action: { ...selectedAction, inputAxis },
        }).includes(pointerContext),
      ),
    );
  }, [form.button, selectedAction]);
  const availableInputChoices = useMemo<readonly PointerInputOption[]>(() => {
    const choices: PointerInputOption[] = [];
    for (const { value: kind, label } of availableTriggerKinds) {
      if (kind === 'wheel') {
        for (const {
          value: source,
          label: sourceLabel,
        } of availableWheelSources) {
          const choice: PointerInputChoice = { kind: 'wheel', source };
          choices.push({
            value: pointerInputChoiceValue(choice),
            label: `ホイール${sourceLabel}`,
            choice,
          });
        }
      } else if (kind === 'drag' && selectedAction?.kind === 'zoom') {
        for (const inputAxis of availableDragAxes) {
          const choice: PointerInputChoice = { kind: 'drag', inputAxis };
          choices.push({
            value: pointerInputChoiceValue(choice),
            label: `ドラッグ（${inputAxis === 'x' ? '横' : '縦'}）`,
            choice,
          });
        }
      } else {
        const choice: PointerInputChoice = { kind };
        choices.push({ value: pointerInputChoiceValue(choice), label, choice });
      }
    }
    return choices;
  }, [
    availableDragAxes,
    availableTriggerKinds,
    availableWheelSources,
    selectedAction,
  ]);

  useEffect(() => {
    const currentValue = pointerInputChoiceValue(inputChoice);
    if (
      availableInputChoices.length > 0 &&
      !availableInputChoices.some(({ value }) => value === currentValue)
    ) {
      const nextChoice = availableInputChoices[0]!.choice;
      setForm((current) =>
        current.kind === 'candidate'
          ? { ...current, inputChoice: nextChoice }
          : current,
      );
    }
  }, [availableInputChoices, inputChoice]);

  const inputChoiceValue = pointerInputChoiceValue(inputChoice);
  const pointerSelectionBinding = useMemo<PointerBinding | null>(
    () =>
      selectedAction
        ? pointerBindingFromForm(
            [],
            inputChoice,
            form.button ?? 'left',
            selectedAction,
            form.modifiers,
            form.key,
            form.exact,
          )
        : null,
    [
      form.button,
      form.exact,
      form.key,
      form.modifiers,
      inputChoice,
      selectedAction,
    ],
  );
  const pointerTrigger: PointerTrigger | null =
    pointerSelectionBinding !== null &&
    (inputChoice.kind === 'wheel' || form.button !== null)
      ? pointerSelectionBinding.trigger
      : null;
  const pointerContextChoices = useMemo<readonly Choice<PointerContext>[]>(
    () =>
      pointerSelectionBinding
        ? CONTEXTS.filter(({ value }) =>
            allowedPointerContexts(pointerSelectionBinding).includes(value),
          )
        : [],
    [pointerSelectionBinding],
  );
  useEffect(() => {
    const allowed = new Set(pointerContextChoices.map(({ value }) => value));
    if (pointerContextChoices.length && !contextInitializationDone.current) {
      contextInitializationDone.current = true;
      if (form.kind === 'candidate')
        setForm((current) => {
          if (current.kind !== 'candidate') return current;
          const filtered = current.selectedContexts.filter((value) =>
            allowed.has(value),
          );
          if (filtered.length || current.selectedContexts.length)
            return { ...current, selectedContexts: filtered };
          return {
            ...current,
            selectedContexts:
              pointerContextChoices.length === 1
                ? [pointerContextChoices[0]!.value]
                : [],
          };
        });
      return;
    }
    if (pointerContextChoices.length && form.kind === 'candidate')
      setForm((current) =>
        current.kind === 'candidate'
          ? {
              ...current,
              selectedContexts: current.selectedContexts.filter((value) =>
                allowed.has(value),
              ),
            }
          : current,
      );
  }, [form.kind, pointerContextChoices]);

  const orderedSelectedContexts: readonly PointerContext[] = isCancel
    ? ['active-gesture']
    : CONTEXTS.flatMap(({ value }) =>
        selectedContexts.includes(value) ? [value] : [],
      );
  const pointerCandidate: PointerBinding | null =
    selectedAction && (isCancel || selectedContexts.length > 0)
      ? pointerBindingFromForm(
          orderedSelectedContexts,
          inputChoice,
          form.button,
          selectedAction,
          form.modifiers,
          form.key,
          form.exact,
        )
      : null;
  const pointerCandidateLabel =
    pointerTrigger !== null && pointerSelectionBinding !== null
      ? pointerInputLabel({
          ...pointerSelectionBinding,
          contexts: orderedSelectedContexts,
        })
      : '';
  const pointerCandidateAllowed =
    pointerCandidate !== null &&
    pointerCandidate.contexts.length > 0 &&
    isAllowedPointerBinding(pointerCandidate);

  const pointerEntries: readonly PointerEntry[] =
    sourceIndex === null
      ? mouse.bindings.map((binding, index) => ({
          binding,
          sourceIndex: index,
        }))
      : bindingEntriesWithoutSource(mouse.bindings, sourceIndex);
  const candidateEntries: readonly PointerEntry[] = pointerCandidate
    ? [...pointerEntries, { binding: pointerCandidate, sourceIndex: null }]
    : [];
  const pointerConflictPlan = pointerCandidate
    ? planPointerConflicts(candidateEntries, mouse.gestureModifiers)
    : null;
  const pointerExposedRemovalChoices = pointerConflictPlan
    ? pointerRemovalChoices(
        pointerConflictPlan.entries,
        pointerConflictPlan.exposedConflicts,
      )
    : [];
  const remainingPointerEntries = (pointerConflictPlan?.entries ?? []).flatMap(
    ({ binding, sourceIndex: entrySourceIndex }) => {
      if (
        entrySourceIndex === null ||
        !form.selectedRemovals.has(entrySourceIndex)
      )
        return [{ binding, sourceIndex: entrySourceIndex }];
      const removal = pointerExposedRemovalChoices.find(
        (choice) => choice.sourceIndex === entrySourceIndex,
      );
      const remaining = removal
        ? withoutPointerContexts(binding, new Set(removal.contexts))
        : binding;
      return remaining
        ? [{ binding: remaining, sourceIndex: entrySourceIndex }]
        : [];
    },
  );
  const remainingPointerInspection = pointerCandidate
    ? inspectMouseBindings(
        remainingPointerEntries.map(({ binding }) => binding),
        mouse.gestureModifiers,
      )
    : null;
  const hasRemainingPointerInspection = Boolean(
    remainingPointerInspection &&
    remainingPointerInspection.conflicts.length === 0 &&
    remainingPointerInspection.unsupportedBindings.length === 0 &&
    remainingPointerInspection.unsupportedGestureModifiers.length === 0,
  );
  const pointerCandidateIsNoop =
    pointerCandidate !== null &&
    (sourceIndex === null
      ? mouse.bindings.some((binding) =>
          samePointerBinding(binding, pointerCandidate),
        )
      : mouse.bindings[sourceIndex] !== undefined &&
        samePointerBinding(mouse.bindings[sourceIndex]!, pointerCandidate));
  const pointerCandidateHasDuplicate =
    pointerCandidate !== null &&
    mouse.bindings.some(
      (binding, index) =>
        index !== sourceIndex &&
        pointerInputActionKey(binding) ===
          pointerInputActionKey(pointerCandidate),
    );
  const pointerCandidateOpponentRows: ReactNode[] =
    pointerConflictPlan?.opponents.map((opponent) => {
      const actionKey = actionGroupKey(opponent.binding.action);
      const actionRemains = remainingPointerEntries.some(
        ({ binding }) => actionGroupKey(binding.action) === actionKey,
      );
      const contexts = orderByChoices(opponent.contexts, CONTEXTS)
        .map(contextLabel)
        .join('、');
      const reason = conflictReasonLabel(opponent.reason);
      return (
        <li className="mouse-binding-conflict" key={opponent.sourceIndex}>
          <span className="mouse-binding-conflict-name">
            {pointerRowLabel(opponent.binding)}（{contexts}）
          </span>
          {reason && (
            <span className="mouse-binding-conflict-note">{reason}</span>
          )}
          {!actionRemains && (
            <span className="mouse-binding-conflict-note">
              この操作の割当がなくなります。
            </span>
          )}
        </li>
      );
    }) ?? [];
  const pointerCandidateExistingGroups = pointerConflictPlan
    ? groupPointerConflicts(
        pointerConflictPlan.entries,
        pointerConflictPlan.exposedConflicts,
      )
    : [];
  const pointerConflictPanel = (
    <ConflictPanel
      ariaLabel="割当の競合"
      candidateIntro={
        pointerCandidateOpponentRows.length > 0
          ? '次の割当と競合します。このまま確定すると、競合先の割当が解除されます。'
          : undefined
      }
      candidateRows={pointerCandidateOpponentRows}
      existingIntro={
        pointerCandidateExistingGroups.length > 0
          ? mode === 'add'
            ? 'この追加で、次の割当どうしが競合します。外す割当を選んでください。'
            : 'この変更で、次の割当どうしが競合します。外す割当を選んでください。'
          : undefined
      }
      existingRows={pointerConflictRows({
        groups: pointerCandidateExistingGroups,
        entries: pointerConflictPlan?.entries ?? [],
        keyPrefix: 'pointer-candidate',
      })}
      choices={pointerExposedRemovalChoices}
      checked={form.selectedRemovals}
      onToggle={(sourceIndexToToggle) =>
        setForm((current) => ({
          ...current,
          selectedRemovals: toggleSetValue(
            current.selectedRemovals,
            sourceIndexToToggle,
          ),
        }))
      }
    />
  );

  const capturePointerButton = (
    nextButton: PointerButton,
    chord: CapturedChord,
  ) =>
    setForm((current) => ({
      ...current,
      button: nextButton,
      modifiers: chord.modifiers,
      ...(chord.key === undefined ? { key: undefined } : { key: chord.key }),
    }));
  const capturePointerKeys = (chord: CapturedChord) =>
    setForm((current) => ({
      ...current,
      modifiers: chord.modifiers,
      ...(chord.key === undefined ? { key: undefined } : { key: chord.key }),
    }));
  const pointerChordLabel = modifierLabel(
    form.modifiers,
    form.key === undefined ? [] : [form.key],
  );
  const hasPointerChord = form.modifiers.length > 0 || form.key !== undefined;
  const pointerInputValue =
    pointerTrigger === null
      ? null
      : `${hasPointerChord ? `${pointerChordLabel}+` : ''}${pointerTrigger.kind === 'wheel' ? 'ホイール' : `${BUTTONS.find(({ value }) => value === pointerTrigger.button)?.label ?? pointerTrigger.button}ボタン`}`;
  const pointerInputAccepts =
    pointerTrigger?.kind === 'wheel' ? 'wheel' : 'button';
  const pointerInputDescription = isCancel
    ? '操作中に押すボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
    : inputChoice.kind === 'double-click'
      ? 'ダブルクリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
      : inputChoice.kind === 'drag'
        ? 'ドラッグに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。'
        : inputChoice.kind === 'wheel'
          ? 'ここでホイールを回してください。そのとき押しているキーを組み合わせます。'
          : 'クリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。';

  const applyCandidate = () => {
    if (
      !pointerCandidateAllowed ||
      !pointerConflictPlan ||
      !remainingPointerInspection
    )
      return;
    if (pointerCandidateIsNoop) {
      onClose();
      return;
    }
    if (
      remainingPointerInspection.conflicts.length ||
      remainingPointerInspection.unsupportedBindings.length ||
      remainingPointerInspection.unsupportedGestureModifiers.length
    )
      return;
    const bindings = rebuildBindingRows(
      mouse.bindings,
      remainingPointerEntries,
      sourceIndex,
    );
    const focus: MouseBindingFocus = {
      kind: isCancel ? 'press' : 'pointer',
      index: bindings.findIndex((binding) => binding === pointerCandidate),
      label: `${pointerRowLabel(pointerCandidate)}を編集`,
    };
    onSave({ bindings }, focus);
  };

  const pointerSelectionTrigger = pointerSelectionBinding?.trigger ?? null;
  const pointerSelectionTable = (table: (typeof POINTER_TABLES)[number]) => {
    if (!pointerSelectionTrigger || !selectedAction) return null;
    const tableContexts = table.groups.flatMap((group) => group.contexts);
    const allowedContexts = new Set(
      pointerContextChoices
        .map(({ value }) => value)
        .filter((context) =>
          tableContexts.some((tableContext) => tableContext === context),
        ),
    );
    if (allowedContexts.size === 0) return null;
    const columns: AssignmentColumn<EditablePointerContext>[] =
      tableContexts.map((context) => ({
        key: context,
        value: context,
        shortLabel: POINTER_CONTEXT_HEADERS[context],
        accessibleName: contextLabel(context),
      }));
    const sourceBinding =
      sourceIndex === null ? undefined : mouse.bindings[sourceIndex];
    const groups: AssignmentTableGroup<EditablePointerContext>[] = [];
    if (sourceBinding) {
      groups.push({
        key: 'original',
        heading: pointerInputLabel(sourceBinding),
        rows: [
          {
            kind: 'selection',
            index: 0,
            input: '元',
            summary: tableContexts
              .filter((context) => sourceBinding.contexts.includes(context))
              .map(contextLabel),
            states: tableContexts.map((context) => {
              const used = sourceBinding.contexts.includes(context);
              const allowed =
                allowedPointerContexts(sourceBinding).includes(context);
              return {
                columnKey: context,
                state: used ? 'used' : allowed ? 'available' : 'unavailable',
              };
            }),
            selection: { kind: 'read-only' },
          },
        ],
      });
    }
    groups.push({
      key: 'candidate',
      heading: pointerCandidateLabel,
      rows: [
        {
          kind: 'selection',
          index: 1,
          input: '変更後',
          summary: [],
          states: tableContexts.map((context) => ({
            columnKey: context,
            state: allowedContexts.has(context)
              ? selectedContexts.includes(context)
                ? 'used'
                : 'available'
              : 'unavailable',
            ...(pointerConflictPlan?.candidateContexts.includes(context)
              ? { conflict: true }
              : {}),
          })),
          selection: {
            kind: 'interactive',
            onChange: (context, checked) => {
              setForm((current) => {
                if (current.kind !== 'candidate') return current;
                const next = new Set(current.selectedContexts);
                if (checked) next.add(context);
                else next.delete(context);
                return {
                  ...current,
                  selectedContexts: CONTEXTS.flatMap(({ value }) =>
                    next.has(value) ? [value] : [],
                  ),
                };
              });
            },
          },
        },
      ],
    });
    return (
      <AssignmentTable
        key={`selection-${table.key}`}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--${table.key} mouse-binding-table--selector`}
        firstHeading="入力"
        secondHeading="行"
        columns={columns}
        {...(table.key === 'surface'
          ? {
              columnGroups: table.groups.map(({ title, contexts }) => ({
                heading: title,
                columnKeys: contexts,
              })),
            }
          : {})}
        cellKind="place"
        groups={groups}
        groupAttribute="data-action"
        emptyMessage=""
        mode={{ kind: 'selection' }}
      />
    );
  };
  const selectionTables = POINTER_TABLES.map(pointerSelectionTable);

  return (
    <div className="mouse-binding-form">
      {form.target.kind === 'choose-operation' && (
        <SettingRow label="操作">
          <label className="mouse-binding-select-field">
            <span className="visually-hidden">操作</span>
            <select
              aria-label="操作"
              value={selectedActionKey}
              onChange={(event) => {
                const selectedActionKey = event.currentTarget.value;
                setForm((current) => {
                  if (current.target.kind === 'choose-operation')
                    return {
                      ...current,
                      target: { ...current.target, selectedActionKey },
                    };
                  return current;
                });
              }}
            >
              <option value="">選択してください</option>
              {actionChoices
                .filter(({ action }) => action.kind !== 'command')
                .map(({ key, label }) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              <optgroup label="コマンド">
                {actionChoices
                  .filter(({ action }) => action.kind === 'command')
                  .map(({ key, label }) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
        </SettingRow>
      )}
      {selectedAction && (
        <>
          {!isCancel && availableInputChoices.length > 1 && (
            <SettingRow label="入力の種類">
              <fieldset
                className="mouse-binding-choice-fieldset"
                aria-label="入力の種類"
              >
                <legend className="visually-hidden">入力の種類</legend>
                <div className="mouse-binding-choice-group">
                  {availableInputChoices.map(({ value, label, choice }) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="mouse-pointer-input-choice"
                        value={value}
                        checked={inputChoiceValue === value}
                        onChange={() =>
                          setForm((current) =>
                            current.kind === 'candidate'
                              ? { ...current, inputChoice: choice }
                              : current,
                          )
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {inputChoice.kind === 'wheel' &&
                  (inputChoice.source === 'y-or-x' ||
                    inputChoice.source === 'xy') && (
                    <p className="operation-settings-row-description">
                      {inputChoice.source === 'y-or-x'
                        ? '縦の回転を使い、縦がなければ横を使います。'
                        : '縦と横の回転を両方使い、二軸に動かします。'}
                    </p>
                  )}
              </fieldset>
            </SettingRow>
          )}
          <SettingRow label="入力">
            <MouseBindingInputField
              label="入力"
              accepts={pointerInputAccepts}
              value={pointerInputValue}
              placeholder={
                pointerInputAccepts === 'wheel'
                  ? ''
                  : 'ここでボタンを押してください'
              }
              description={pointerInputDescription}
              hideLabel
              {...(pointerInputAccepts === 'button'
                ? { onButton: capturePointerButton }
                : {})}
              onKeys={capturePointerKeys}
            />
          </SettingRow>
          {isCancel &&
            mode === 'replace' &&
            sourceIndex !== null &&
            mouse.bindings[sourceIndex] && (
              <div className="mouse-binding-original">
                {pointerInputLabel(mouse.bindings[sourceIndex]!)}（
                {mouse.bindings[sourceIndex]!.contexts.map(contextLabel).join(
                  '、',
                )}
                ）
              </div>
            )}
          {isCancel && (
            <div className="mouse-binding-candidate-row">
              {mode === 'replace' && <span aria-hidden="true">→</span>}
              <p role="status">{pointerCandidateLabel}</p>
            </div>
          )}
          <SettingRow label="完全一致">
            <div className="mouse-binding-exact-field">
              <label className="operation-settings-checkbox">
                <input
                  type="checkbox"
                  aria-label="完全一致"
                  aria-describedby="mouse-binding-exact-description"
                  checked={form.exact}
                  onChange={(event) => {
                    const exact = event.currentTarget.checked;
                    setForm((current) => ({ ...current, exact }));
                  }}
                />
              </label>
              <p
                id="mouse-binding-exact-description"
                className="operation-settings-row-description"
              >
                割当に含まれないキーを押していると働きません。この操作の補助割当のキーは使えます。
              </p>
            </div>
          </SettingRow>
          {!isCancel && (
            <div className="mouse-binding-selector-tables">
              <h3 className="mouse-binding-subsection-title">機能する場所</h3>
              {selectionTables}
            </div>
          )}
          {!isCancel && selectedContexts.length === 0 && (
            <p role="status">場所を1つ以上選んでください。</p>
          )}
          {pointerCandidateHasDuplicate && !pointerCandidateIsNoop && (
            <p role="status">
              同じ入力と操作の行がほかにあります。別の行として保存します。
            </p>
          )}
        </>
      )}
      {pointerConflictPanel}
      <footer className="operation-settings-child-actions">
        <button
          type="button"
          disabled={
            !pointerCandidate ||
            (!isCancel && selectedContexts.length === 0) ||
            (!isCancel && !pointerCandidateAllowed) ||
            (!pointerCandidateIsNoop && !hasRemainingPointerInspection)
          }
          onClick={applyCandidate}
        >
          {pointerConflictPlan?.opponents.length
            ? mode === 'add'
              ? '競合先を外して追加'
              : '競合先を外して変更'
            : mode === 'add'
              ? '追加'
              : '変更'}
        </button>
        <button type="button" onClick={onClose}>
          キャンセル
        </button>
      </footer>
    </div>
  );
}
