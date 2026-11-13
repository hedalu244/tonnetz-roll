import type {
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  PointerAction,
  PointerBinding,
  PointerContext,
  EditablePointerContext,
} from '../application/config';
import {
  allowedGestureScopes,
  allowedPointerContexts,
} from '../application/config';
import {
  AssignmentTable,
  type AssignmentColumn,
  type AssignmentTableAction,
  type AssignmentTableGroup,
  type AssignmentTableRow,
} from './AssignmentTable';
import {
  GESTURE_TABLES,
  POINTER_CONTEXT_HEADERS,
  POINTER_TABLES,
  gestureEffectLabel,
  gestureRowLabel,
  modifierLabel,
  pointerActionLabel,
  pointerInputLabel,
  pointerRowLabel,
  contextLabel,
  scopeLabel,
} from './mouseBindingLabels';
import {
  actionGroupKey,
  canIntegratePointerRows,
  effectKey,
  sameGestureEffectModifiers,
  sortedGestureRows,
  sortedPointerRows,
} from './mouseBindingRows';

type IndexedPointerEntry = Readonly<{
  binding: PointerBinding;
  sourceIndex: number;
}>;
type IndexedGestureEntry = Readonly<{
  binding: GestureModifierBinding;
  sourceIndex: number;
}>;

export type OpenMouseBindingCandidate = (
  target: 'pointer' | 'gesture',
  mode: 'add' | 'replace',
  sourceIndex: number | null,
  candidateContext: PointerContext | null,
  scope: GestureModifierScope | null,
  fixedAction?: PointerAction | null,
  fixedEffect?: GestureModifierEffect | null,
) => void;

export function PointerAssignmentTables({
  bindings,
  operationOpen,
  onOpenCandidate,
  onDelete,
  onIntegrate,
}: Readonly<{
  bindings: readonly PointerBinding[];
  operationOpen: boolean;
  onOpenCandidate: OpenMouseBindingCandidate;
  onDelete: (sourceIndex: number) => void;
  onIntegrate: (
    target: 'pointer',
    sourceIndex: number,
    previousSourceIndex: number,
  ) => void;
}>) {
  const startRows = sortedPointerRows(bindings).filter(
    ({ binding }) => binding.trigger.kind !== 'press',
  );
  const pointerGroups: {
    key: string;
    action: PointerAction;
    entries: IndexedPointerEntry[];
  }[] = [];
  for (const entry of startRows) {
    const key = actionGroupKey(entry.binding.action);
    const group = pointerGroups.find((candidate) => candidate.key === key);
    if (group) group.entries.push(entry);
    else
      pointerGroups.push({
        key,
        action:
          entry.binding.action.kind === 'zoom'
            ? { kind: 'zoom', axis: entry.binding.action.axis }
            : entry.binding.action,
        entries: [entry],
      });
  }

  const pointerTable = (table: (typeof POINTER_TABLES)[number]) => {
    const tableContexts = table.groups.flatMap((group) => group.contexts);
    const columns: AssignmentColumn<EditablePointerContext>[] =
      tableContexts.map((context) => ({
        key: context,
        value: context,
        shortLabel: POINTER_CONTEXT_HEADERS[context],
        accessibleName: contextLabel(context),
      }));
    const groups: AssignmentTableGroup<EditablePointerContext>[] =
      pointerGroups.flatMap((group) => {
        const entries = group.entries.filter(({ binding }) =>
          binding.contexts.some((context) =>
            tableContexts.some((tableContext) => tableContext === context),
          ),
        );
        if (!entries.length) return [];
        const rows: AssignmentTableRow<EditablePointerContext>[] = entries.map(
          ({ binding, sourceIndex }, rowIndex) => {
            const otherTable = POINTER_TABLES.find(
              (candidate) =>
                candidate.key !== table.key &&
                binding.contexts.some((context) =>
                  candidate.groups.some((candidateGroup) =>
                    candidateGroup.contexts.some(
                      (candidateContext) => candidateContext === context,
                    ),
                  ),
                ),
            );
            const previous = entries[rowIndex - 1];
            const canIntegrate =
              previous !== undefined &&
              canIntegratePointerRows(previous.binding, binding);
            const actions: AssignmentTableAction[] = [
              {
                key: 'edit',
                label: '編集',
                accessibleName: `${pointerRowLabel(binding)}を編集`,
                disabled: operationOpen,
                onClick: () =>
                  onOpenCandidate(
                    'pointer',
                    'replace',
                    sourceIndex,
                    null,
                    null,
                    binding.action.kind === 'zoom'
                      ? { kind: 'zoom', axis: binding.action.axis }
                      : binding.action,
                  ),
              },
              {
                key: 'delete',
                label: '削除',
                accessibleName: `${pointerRowLabel(binding)}を削除`,
                disabled: operationOpen,
                onClick: () => onDelete(sourceIndex),
              },
            ];
            if (canIntegrate && previous)
              actions.push({
                key: 'integrate',
                label: '統合',
                accessibleName: `${pointerRowLabel(binding)}を上の行と統合`,
                disabled: operationOpen,
                onClick: () =>
                  onIntegrate('pointer', sourceIndex, previous.sourceIndex),
              });
            return {
              kind: 'display',
              index: sourceIndex,
              input: pointerInputLabel(binding),
              summary: tableContexts
                .filter((context) => binding.contexts.includes(context))
                .map(contextLabel),
              ...(otherTable
                ? { note: `（${otherTable.title}でも使う）` }
                : {}),
              states: tableContexts.map((context) => {
                const used = binding.contexts.includes(context);
                const allowed =
                  allowedPointerContexts(binding).includes(context);
                return {
                  columnKey: context,
                  state: used ? 'used' : allowed ? 'available' : 'unavailable',
                };
              }),
              actions,
            };
          },
        );
        return [
          {
            key: group.key,
            heading: pointerActionLabel(group.action),
            rows,
            addAction: {
              key: 'add',
              label: '追加',
              accessibleName: `${pointerActionLabel(group.action)}の入力を追加`,
              disabled: operationOpen,
              onClick: () =>
                onOpenCandidate(
                  'pointer',
                  'add',
                  null,
                  null,
                  null,
                  group.action.kind === 'zoom'
                    ? { kind: 'zoom', axis: group.action.axis }
                    : group.action,
                ),
            },
          },
        ];
      });
    return (
      <AssignmentTable
        key={table.key}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--${table.key}`}
        firstHeading="操作"
        secondHeading="入力"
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
        emptyMessage="割当はありません。"
        mode={{ kind: 'display' }}
      />
    );
  };

  return <>{POINTER_TABLES.map(pointerTable)}</>;
}

export function PressCancellationList({
  bindings,
  operationOpen,
  onOpenCandidate,
  onDelete,
  onIntegrate,
}: Readonly<{
  bindings: readonly PointerBinding[];
  operationOpen: boolean;
  onOpenCandidate: OpenMouseBindingCandidate;
  onDelete: (sourceIndex: number) => void;
  onIntegrate: (
    target: 'pointer',
    sourceIndex: number,
    previousSourceIndex: number,
  ) => void;
}>) {
  const pressGroups: {
    key: string;
    action: PointerAction;
    entries: IndexedPointerEntry[];
  }[] = [];
  for (const entry of sortedPointerRows(bindings).filter(
    ({ binding }) => binding.trigger.kind === 'press',
  )) {
    const key = actionGroupKey(entry.binding.action);
    const group = pressGroups.find((candidate) => candidate.key === key);
    if (group) group.entries.push(entry);
    else
      pressGroups.push({ key, action: entry.binding.action, entries: [entry] });
  }
  return (
    <section className="mouse-binding-press-list">
      <h4>操作中に別のボタンを押したとき</h4>
      <p className="operation-settings-row-description">
        操作中に別のボタンを押したときの取消の割当です。
      </p>
      <div className="mouse-binding-list" role="list" aria-label="操作中の割当">
        {pressGroups.map(({ key, action, entries }) => (
          <section
            className="mouse-binding-press-group"
            role="listitem"
            key={key}
          >
            <strong>{pointerActionLabel(action)}</strong>
            {entries.map(({ binding, sourceIndex }, rowIndex) => {
              const previous = entries[rowIndex - 1];
              const canIntegrate =
                previous !== undefined &&
                canIntegratePointerRows(previous.binding, binding);
              return (
                <div
                  className="mouse-binding-press-row"
                  key={sourceIndex}
                  data-binding-index={sourceIndex}
                >
                  <span>{pointerInputLabel(binding)}</span>
                  <button
                    type="button"
                    disabled={operationOpen}
                    aria-label={`${pointerRowLabel(binding)}を編集`}
                    onClick={() =>
                      onOpenCandidate(
                        'pointer',
                        'replace',
                        sourceIndex,
                        'active-gesture',
                        null,
                        binding.action,
                      )
                    }
                  >
                    編集
                  </button>
                  <button
                    type="button"
                    disabled={operationOpen}
                    aria-label={`${pointerRowLabel(binding)}を削除`}
                    onClick={() => onDelete(sourceIndex)}
                  >
                    削除
                  </button>
                  {canIntegrate && previous && (
                    <button
                      type="button"
                      disabled={operationOpen}
                      aria-label={`${pointerRowLabel(binding)}を上の行と統合`}
                      onClick={() =>
                        onIntegrate(
                          'pointer',
                          sourceIndex,
                          previous.sourceIndex,
                        )
                      }
                    >
                      統合
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              disabled={operationOpen}
              aria-label={`${pointerActionLabel(action)}の入力を追加`}
              onClick={() =>
                onOpenCandidate(
                  'pointer',
                  'add',
                  null,
                  'active-gesture',
                  null,
                  action,
                )
              }
            >
              追加
            </button>
          </section>
        ))}
      </div>
      <button
        type="button"
        disabled={operationOpen}
        aria-label="操作中の割当に操作を追加"
        onClick={() =>
          onOpenCandidate('pointer', 'add', null, 'active-gesture', null)
        }
      >
        操作を追加
      </button>
    </section>
  );
}

export function GestureAssignmentTables({
  bindings,
  operationOpen,
  onOpenCandidate,
  onDelete,
  onIntegrate,
}: Readonly<{
  bindings: readonly GestureModifierBinding[];
  operationOpen: boolean;
  onOpenCandidate: OpenMouseBindingCandidate;
  onDelete: (sourceIndex: number) => void;
  onIntegrate: (
    target: 'gesture',
    sourceIndex: number,
    previousSourceIndex: number,
  ) => void;
}>) {
  const gestureGroups: {
    key: string;
    effect: GestureModifierEffect;
    entries: IndexedGestureEntry[];
  }[] = [];
  for (const entry of sortedGestureRows(bindings)) {
    const key = effectKey(entry.binding.effect);
    const group = gestureGroups.find((candidate) => candidate.key === key);
    if (group) group.entries.push(entry);
    else
      gestureGroups.push({
        key,
        effect: entry.binding.effect,
        entries: [entry],
      });
  }

  const gestureTable = (table: (typeof GESTURE_TABLES)[number]) => {
    const columns: AssignmentColumn<GestureModifierScope>[] = table.columns.map(
      ({ value, shortLabel }) => ({
        key: value,
        value,
        shortLabel,
        accessibleName: scopeLabel(value),
      }),
    );
    const tableScopes = table.columns.map(({ value }) => value);
    const groups: AssignmentTableGroup<GestureModifierScope>[] =
      gestureGroups.flatMap((group) => {
        const entries = group.entries.filter(({ binding }) =>
          binding.scopes.some((scope) => tableScopes.includes(scope)),
        );
        if (!entries.length) return [];
        const rows: AssignmentTableRow<GestureModifierScope>[] = entries.map(
          ({ binding, sourceIndex }, rowIndex) => {
            const previous = entries[rowIndex - 1];
            const canIntegrate =
              previous !== undefined &&
              sameGestureEffectModifiers(previous.binding, binding);
            const label = gestureRowLabel(binding);
            const actions: AssignmentTableAction[] = [
              {
                key: 'edit',
                label: '編集',
                accessibleName: `${label}を編集`,
                disabled: operationOpen,
                onClick: () =>
                  onOpenCandidate(
                    'gesture',
                    'replace',
                    sourceIndex,
                    null,
                    null,
                    null,
                    group.effect,
                  ),
              },
              {
                key: 'delete',
                label: '削除',
                accessibleName: `${label}を削除`,
                disabled: operationOpen,
                onClick: () => onDelete(sourceIndex),
              },
            ];
            if (canIntegrate && previous)
              actions.push({
                key: 'integrate',
                label: '統合',
                accessibleName: `${label}を上の行と統合`,
                disabled: operationOpen,
                onClick: () =>
                  onIntegrate('gesture', sourceIndex, previous.sourceIndex),
              });
            const allowedScopes = allowedGestureScopes(binding.effect);
            return {
              kind: 'display',
              index: sourceIndex,
              input: modifierLabel(
                binding.modifiers,
                binding.key === undefined ? [] : [binding.key],
              ),
              summary: table.columns
                .filter(({ value }) => binding.scopes.includes(value))
                .map(({ value }) => scopeLabel(value)),
              states: table.columns.map(({ value }) => ({
                columnKey: value,
                state: binding.scopes.includes(value)
                  ? 'used'
                  : allowedScopes.includes(value)
                    ? 'available'
                    : 'unavailable',
              })),
              actions,
            };
          },
        );
        return [
          {
            key: group.key,
            heading: gestureEffectLabel(group.effect),
            rows,
            addAction: {
              key: 'add',
              label: '追加',
              accessibleName: `${gestureEffectLabel(group.effect)}のキーを追加`,
              disabled: operationOpen,
              onClick: () =>
                onOpenCandidate(
                  'gesture',
                  'add',
                  null,
                  null,
                  null,
                  null,
                  group.effect,
                ),
            },
          },
        ];
      });
    return (
      <AssignmentTable
        key={table.key}
        title={table.title}
        ariaLabel={table.ariaLabel}
        className={`mouse-binding-table--gesture mouse-binding-table--${table.key}`}
        firstHeading="効果"
        secondHeading="キー"
        columns={columns}
        cellKind="scope"
        groups={groups}
        groupAttribute="data-effect"
        emptyMessage="割当はありません。"
        mode={{ kind: 'display' }}
      />
    );
  };
  return <>{GESTURE_TABLES.map(gestureTable)}</>;
}
