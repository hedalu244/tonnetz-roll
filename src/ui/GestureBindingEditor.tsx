import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  GestureModifierBinding,
  GestureModifierScope,
  MousePreferences,
} from '../application/config';
import {
  allowedGestureScopes,
  inspectMouseBindings,
  isAllowedGestureModifierBinding,
} from '../application/config';
import {
  groupPointerConflicts,
  planGestureConflicts,
  type GestureEntry,
  type PointerEntry,
} from './mouseBindingConflicts';
import {
  AssignmentTable,
  type AssignmentColumn,
  type AssignmentTableGroup,
} from './AssignmentTable';
import {
  GESTURE_TABLES,
  SCOPES,
  gestureRowLabel,
  modifierLabel,
  orderByChoices,
  scopeLabel,
} from './mouseBindingLabels';
import {
  effectKey,
  sameGestureBinding,
  sameGestureEffectModifiers,
} from './mouseBindingRows';
import { gestureEffectChoices } from './mouseBindingEditorOptions';
import { rebuildBindingRows } from './mouseBindingEdits';
import { ConflictPanel } from './MouseBindingConflictPanel';
import { pointerConflictRows } from './MouseBindingConflictRows';
import { SettingRow } from './SettingControls';
import { MouseBindingInputField } from './MouseBindingInputField';
import type { CapturedChord } from './MouseBindingInputField';
import type {
  GestureBindingEditorInitial,
  MouseBindingFocus,
  MouseBindingPatch,
} from './mouseBindingEditorState';

type Props = Readonly<{
  mouse: MousePreferences;
  initial: GestureBindingEditorInitial;
  onSave: (patch: MouseBindingPatch, focus?: MouseBindingFocus) => void;
  onClose: () => void;
}>;

export function GestureBindingEditor({
  mouse,
  initial,
  onSave,
  onClose,
}: Props) {
  const [form, setForm] = useState(initial);
  const effectChoices = useMemo(() => gestureEffectChoices(), []);
  const selectedEffectKey =
    form.target.kind === 'choose-effect' ? form.target.selectedEffectKey : '';
  const selectedEffect =
    form.target.kind === 'choose-effect'
      ? effectChoices.find(({ key }) => key === selectedEffectKey)?.effect
      : form.target.effect;
  const sourceIndex =
    form.target.kind === 'edit' ? form.target.sourceIndex : null;
  const mode = sourceIndex === null ? 'add' : 'replace';
  const allowedScopes = useMemo(
    () => (selectedEffect ? allowedGestureScopes(selectedEffect) : []),
    [selectedEffect],
  );
  const selectedGestureScopes = form.selectedScopes;
  const gestureCandidate: GestureModifierBinding | null =
    selectedGestureScopes.length > 0 && selectedEffect
      ? {
          scopes: SCOPES.flatMap(({ value }) =>
            selectedGestureScopes.includes(value) ? [value] : [],
          ),
          modifiers: form.modifiers,
          ...(form.key === undefined ? {} : { key: form.key }),
          effect: selectedEffect,
        }
      : null;
  const gestureCandidateAllowed =
    gestureCandidate !== null &&
    gestureCandidate.scopes.every((scope) => allowedScopes.includes(scope)) &&
    isAllowedGestureModifierBinding(gestureCandidate);
  const gestureCandidateEntries: readonly GestureEntry[] = gestureCandidate
    ? [
        ...(sourceIndex === null
          ? mouse.gestureModifiers.map((binding, index) => ({
              binding,
              sourceIndex: index,
            }))
          : mouse.gestureModifiers.flatMap((binding, index) =>
              index === sourceIndex ? [] : [{ binding, sourceIndex: index }],
            )),
        { binding: gestureCandidate, sourceIndex: null },
      ]
    : [];
  const gestureConflictPlan = gestureCandidate
    ? planGestureConflicts(mouse.bindings, gestureCandidateEntries)
    : null;
  const remainingGestureEntries = gestureConflictPlan?.entries ?? [];
  const remainingGestureBindings = remainingGestureEntries.map(
    ({ binding }) => binding,
  );
  const remainingGestureInspection = gestureCandidate
    ? inspectMouseBindings(mouse.bindings, remainingGestureBindings)
    : null;
  const gestureCandidateIsNoop =
    gestureCandidate !== null &&
    (sourceIndex === null
      ? mouse.gestureModifiers.some((binding) =>
          sameGestureBinding(binding, gestureCandidate),
        )
      : mouse.gestureModifiers[sourceIndex] !== undefined &&
        sameGestureBinding(
          mouse.gestureModifiers[sourceIndex]!,
          gestureCandidate,
        ));
  const gestureCandidateHasDuplicate =
    gestureCandidate !== null &&
    mouse.gestureModifiers.some(
      (binding, index) =>
        index !== sourceIndex &&
        sameGestureEffectModifiers(binding, gestureCandidate),
    );
  const gestureCandidateOpponentRows: ReactNode[] =
    gestureConflictPlan?.opponents.map((opponent) => {
      const sameEffectRemains = remainingGestureEntries.some(
        ({ binding }) =>
          effectKey(binding.effect) === effectKey(opponent.binding.effect),
      );
      const scopes = orderByChoices(opponent.scopes, SCOPES)
        .map(scopeLabel)
        .join('、');
      return (
        <li className="mouse-binding-conflict" key={opponent.sourceIndex}>
          <span className="mouse-binding-conflict-name">
            {gestureRowLabel(opponent.binding)}（{scopes}）
          </span>
          {!sameEffectRemains && (
            <span className="mouse-binding-conflict-note">
              この効果の割当がなくなります。
            </span>
          )}
        </li>
      );
    }) ?? [];
  const pointerEntries: readonly PointerEntry[] = mouse.bindings.map(
    (binding, sourceIndex) => ({ binding, sourceIndex }),
  );
  const gestureCandidatePointerGroups = gestureConflictPlan
    ? groupPointerConflicts(
        pointerEntries,
        gestureConflictPlan.pointerConflicts,
      )
    : [];
  const gestureConflictPanel = (
    <ConflictPanel
      ariaLabel="補助割当の競合"
      candidateIntro={
        gestureCandidateOpponentRows.length > 0
          ? '次の割当と競合します。このまま確定すると、競合先の割当が解除されます。'
          : undefined
      }
      candidateRows={gestureCandidateOpponentRows}
      existingIntro={
        gestureCandidatePointerGroups.length > 0
          ? 'この補助割当で、次の開始割当どうしが競合します。キーか機能する操作を変えてください。'
          : undefined
      }
      existingRows={pointerConflictRows({
        groups: gestureCandidatePointerGroups,
        entries: pointerEntries,
        keyPrefix: 'gesture-pointer',
      })}
    />
  );
  const hasGestureConflictOpponents =
    (gestureConflictPlan?.opponents.length ?? 0) > 0;
  const canApply = Boolean(
    gestureCandidate &&
    gestureCandidateAllowed &&
    (gestureCandidateIsNoop ||
      ((form.modifiers.length > 0 || form.key !== undefined) &&
        remainingGestureInspection &&
        remainingGestureInspection.conflicts.length === 0 &&
        (gestureConflictPlan?.pointerConflicts.length ?? 0) === 0 &&
        remainingGestureInspection.unsupportedGestureModifiers.length === 0)),
  );
  const gestureChordLabel = modifierLabel(
    form.modifiers,
    form.key === undefined ? [] : [form.key],
  );
  const hasGestureChord = form.modifiers.length > 0 || form.key !== undefined;

  const captureGestureKey = (chord: CapturedChord) =>
    setForm((current) => ({
      ...current,
      modifiers: chord.modifiers,
      ...(chord.key === undefined ? { key: undefined } : { key: chord.key }),
    }));
  const applyCandidate = () => {
    if (
      !gestureCandidate ||
      !gestureConflictPlan ||
      !remainingGestureInspection
    )
      return;
    if (gestureCandidateIsNoop) {
      onClose();
      return;
    }
    if (
      remainingGestureInspection.conflicts.length ||
      gestureConflictPlan.pointerConflicts.length ||
      remainingGestureInspection.unsupportedGestureModifiers.length
    )
      return;
    const bindings = rebuildBindingRows(
      mouse.gestureModifiers,
      remainingGestureEntries,
      sourceIndex,
    );
    const focus: MouseBindingFocus | undefined =
      sourceIndex === null
        ? undefined
        : {
            kind: 'gesture',
            index: bindings.findIndex(
              (binding) => binding === gestureCandidate,
            ),
            label: `${gestureRowLabel(gestureCandidate)}を編集`,
          };
    onSave({ gestureModifiers: bindings }, focus);
  };

  const gestureSelectionTable = (table: (typeof GESTURE_TABLES)[number]) => {
    if (!selectedEffect) return null;
    const tableScopes = table.columns.map(({ value }) => value);
    const allowedTableScopes = allowedScopes.filter((scope) =>
      tableScopes.includes(scope),
    );
    if (allowedTableScopes.length === 0) return null;
    const columns: AssignmentColumn<GestureModifierScope>[] = table.columns.map(
      ({ value, shortLabel }) => ({
        key: value,
        value,
        shortLabel,
        accessibleName: scopeLabel(value),
      }),
    );
    const sourceBinding =
      sourceIndex === null ? undefined : mouse.gestureModifiers[sourceIndex];
    const groups: AssignmentTableGroup<GestureModifierScope>[] = [];
    if (sourceBinding) {
      const sourceAllowedScopes = allowedGestureScopes(sourceBinding.effect);
      groups.push({
        key: 'original',
        heading: modifierLabel(
          sourceBinding.modifiers,
          sourceBinding.key === undefined ? [] : [sourceBinding.key],
        ),
        rows: [
          {
            kind: 'selection',
            index: 0,
            input: '元',
            summary: table.columns
              .filter(({ value }) => sourceBinding.scopes.includes(value))
              .map(({ value }) => scopeLabel(value)),
            states: tableScopes.map((scope) => ({
              columnKey: scope,
              state: sourceBinding.scopes.includes(scope)
                ? 'used'
                : sourceAllowedScopes.includes(scope)
                  ? 'available'
                  : 'unavailable',
            })),
            selection: { kind: 'read-only' },
          },
        ],
      });
    }
    groups.push({
      key: 'candidate',
      heading: hasGestureChord ? gestureChordLabel : '',
      rows: [
        {
          kind: 'selection',
          index: 1,
          input: '変更後',
          summary: [],
          states: tableScopes.map((scope) => ({
            columnKey: scope,
            state: allowedScopes.includes(scope)
              ? selectedGestureScopes.includes(scope)
                ? 'used'
                : 'available'
              : 'unavailable',
            ...(gestureConflictPlan?.candidateScopes.includes(scope)
              ? { conflict: true }
              : {}),
          })),
          selection: {
            kind: 'interactive',
            onChange: (scope, checked) => {
              setForm((current) => {
                const next = new Set(current.selectedScopes);
                if (checked) next.add(scope);
                else next.delete(scope);
                return {
                  ...current,
                  selectedScopes: SCOPES.flatMap(({ value }) =>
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
        className={`mouse-binding-table--gesture mouse-binding-table--${table.key} mouse-binding-table--selector`}
        firstHeading="キー"
        secondHeading="行"
        columns={columns}
        cellKind="scope"
        groups={groups}
        groupAttribute="data-effect"
        emptyMessage=""
        mode={{ kind: 'selection' }}
      />
    );
  };
  const selectionTables = GESTURE_TABLES.map(gestureSelectionTable);

  return (
    <div className="mouse-binding-form">
      {form.target.kind === 'choose-effect' && (
        <SettingRow label="効果">
          <label className="mouse-binding-select-field">
            <span className="visually-hidden">効果</span>
            <select
              aria-label="効果"
              value={selectedEffectKey}
              onChange={(event) => {
                const selectedEffectKey = event.currentTarget.value;
                const effect = effectChoices.find(
                  (choice) => choice.key === selectedEffectKey,
                )?.effect;
                const scopes = effect ? allowedGestureScopes(effect) : [];
                setForm((current) => ({
                  ...current,
                  target:
                    current.target.kind === 'choose-effect'
                      ? { ...current.target, selectedEffectKey }
                      : current.target,
                  selectedScopes: scopes.length === 1 ? scopes : [],
                }));
              }}
            >
              <option value="">選択してください</option>
              {effectChoices.map(({ key, label }) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </SettingRow>
      )}
      {(form.target.kind !== 'choose-effect' || selectedEffect) && (
        <SettingRow label="キー">
          <MouseBindingInputField
            label="キー"
            accepts="key"
            value={hasGestureChord ? gestureChordLabel : null}
            placeholder="ここでキーを押してください"
            description="使うキーを、ここで押してください。同時に押したキーをまとめて使います。"
            hideLabel
            onKeys={captureGestureKey}
          />
        </SettingRow>
      )}
      {(form.target.kind !== 'choose-effect' || selectedEffect) && (
        <div className="mouse-binding-selector-tables">
          <h3 className="mouse-binding-subsection-title">機能する操作</h3>
          {selectionTables}
        </div>
      )}
      {gestureCandidateHasDuplicate && !gestureCandidateIsNoop && (
        <p role="status">
          同じキーと効果の行がほかにあります。別の行として保存します。
        </p>
      )}
      {gestureConflictPanel}
      <footer className="operation-settings-child-actions">
        <button type="button" disabled={!canApply} onClick={applyCandidate}>
          {hasGestureConflictOpponents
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
