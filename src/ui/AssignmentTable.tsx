export type AssignmentColumn<Value extends string = string> = Readonly<{
  key: Value;
  value: Value;
  shortLabel: string;
  accessibleName: string;
}>;

export type AssignmentTableAction = Readonly<{
  key: string;
  label: string;
  accessibleName: string;
  disabled: boolean;
  onClick: () => void;
}>;

export type AssignmentCellState<Value extends string = string> = Readonly<{
  columnKey: Value;
  state: 'used' | 'available' | 'unavailable';
  conflict?: boolean;
}>;

export type AssignmentRowSelection<Value extends string = string> =
  | Readonly<{ kind: 'read-only' }>
  | Readonly<{
      kind: 'interactive';
      onChange: (columnKey: Value, checked: boolean) => void;
    }>;

type AssignmentTableRowBase<Value extends string> = Readonly<{
  index: number;
  input: string;
  summary: readonly string[];
  states: readonly AssignmentCellState<Value>[];
}>;

export type AssignmentTableRow<Value extends string = string> =
  | (AssignmentTableRowBase<Value> &
      Readonly<{
        kind: 'display';
        note?: string;
        actions: readonly AssignmentTableAction[];
      }>)
  | (AssignmentTableRowBase<Value> &
      Readonly<{
        kind: 'selection';
        selection: AssignmentRowSelection<Value>;
      }>);

export type AssignmentTableGroup<Value extends string = string> = Readonly<{
  key: string;
  heading: string;
  rows: readonly AssignmentTableRow<Value>[];
  addAction?: AssignmentTableAction;
}>;

export type AssignmentTableMode =
  Readonly<{ kind: 'display' }> | Readonly<{ kind: 'selection' }>;

export function AssignmentStateCell<Value extends string>({
  kind,
  value,
  label,
  state,
  conflict = false,
  selection,
}: Readonly<{
  kind: 'place' | 'scope';
  value: Value;
  label: string;
  state: 'used' | 'available' | 'unavailable';
  conflict?: boolean;
  selection?: Extract<AssignmentRowSelection<Value>, { kind: 'interactive' }>;
}>) {
  return (
    <td
      className={selection ? 'mouse-binding-selector-cell' : undefined}
      data-place={kind === 'place' ? 'true' : undefined}
      data-context={kind === 'place' ? value : undefined}
      data-scope={kind === 'scope' ? value : undefined}
      data-state={state}
      data-conflict={conflict ? 'true' : undefined}
      aria-hidden={state === 'unavailable' && !selection ? true : undefined}
    >
      {selection ? (
        <label className="mouse-binding-selector-toggle">
          <input
            type="checkbox"
            aria-label={label}
            checked={state === 'used'}
            disabled={state === 'unavailable'}
            onChange={(event) =>
              selection.onChange(value, event.currentTarget.checked)
            }
          />
          {state === 'used' && <span aria-hidden="true">●</span>}
        </label>
      ) : (
        state === 'used' && (
          <>
            <span aria-hidden="true">●</span>
            <span className="visually-hidden">{label}</span>
          </>
        )
      )}
    </td>
  );
}

function AssignmentSummary({
  values,
}: Readonly<{ values: readonly string[] }>) {
  return (
    <span className="mouse-binding-places-summary">
      {values.map((value, index) => (
        <span key={`${value}-${index}`}>
          {index > 0 && '、'}
          <span className="mouse-binding-summary-name">{value}</span>
        </span>
      ))}
    </span>
  );
}

export function AssignmentTable<Value extends string>({
  title,
  ariaLabel,
  className,
  firstHeading,
  secondHeading,
  columns,
  columnGroups,
  cellKind,
  groups,
  emptyMessage,
  groupAttribute,
  mode,
}: Readonly<{
  title: string;
  ariaLabel: string;
  className: string;
  firstHeading: string;
  secondHeading: string;
  columns: readonly AssignmentColumn<Value>[];
  columnGroups?: readonly Readonly<{
    heading: string | null;
    columnKeys: readonly Value[];
  }>[];
  cellKind: 'place' | 'scope';
  groups: readonly AssignmentTableGroup<Value>[];
  emptyMessage: string;
  groupAttribute: 'data-action' | 'data-effect';
  mode: AssignmentTableMode;
}>) {
  const groupedHeaders = columnGroups !== undefined;
  const selectionMode = mode.kind === 'selection';

  return (
    <section className="mouse-binding-table-section">
      <h4>{title}</h4>
      <div className="mouse-binding-table-wrap">
        <table
          className={`mouse-binding-table ${className}`}
          aria-label={ariaLabel}
        >
          <colgroup>
            <col />
            <col />
            {columns.map(({ key, value }) => (
              <col
                key={key}
                data-place-column={cellKind === 'place' ? 'true' : undefined}
                data-context={cellKind === 'place' ? value : undefined}
                data-scope-column={cellKind === 'scope' ? 'true' : undefined}
                data-scope={cellKind === 'scope' ? value : undefined}
              />
            ))}
            {!selectionMode && (
              <>
                <col />
                <col />
              </>
            )}
          </colgroup>
          <thead>
            {groupedHeaders ? (
              <>
                <tr>
                  <th rowSpan={2} scope="col">
                    {selectionMode ? (
                      <span className="visually-hidden">元と変更後</span>
                    ) : (
                      firstHeading
                    )}
                  </th>
                  <th rowSpan={2} scope="col">
                    {selectionMode ? firstHeading : secondHeading}
                  </th>
                  {columnGroups.map(({ heading, columnKeys }) => (
                    <th
                      key={columnKeys.join(':')}
                      scope={heading === null ? 'col' : 'colgroup'}
                      colSpan={columnKeys.length}
                    >
                      {heading}
                    </th>
                  ))}
                  {!selectionMode && (
                    <>
                      <th rowSpan={2} scope="col">
                        編集・削除
                      </th>
                      <th rowSpan={2} scope="col">
                        追加
                      </th>
                    </>
                  )}
                </tr>
                <tr>
                  {columns.map((column) => (
                    <AssignmentColumnHeading
                      key={column.key}
                      column={column}
                      cellKind={cellKind}
                    />
                  ))}
                </tr>
              </>
            ) : (
              <tr>
                <th scope="col">
                  {selectionMode ? (
                    <span className="visually-hidden">元と変更後</span>
                  ) : (
                    firstHeading
                  )}
                </th>
                <th scope="col">
                  {selectionMode ? firstHeading : secondHeading}
                </th>
                {columns.map((column) => (
                  <AssignmentColumnHeading
                    key={column.key}
                    column={column}
                    cellKind={cellKind}
                  />
                ))}
                {!selectionMode && (
                  <>
                    <th scope="col">編集・削除</th>
                    <th scope="col">追加</th>
                  </>
                )}
              </tr>
            )}
          </thead>
          {groups.map(({ key, heading, rows, addAction }) => (
            <tbody
              key={key}
              {...(groupAttribute === 'data-action'
                ? { 'data-action': key }
                : { 'data-effect': key })}
            >
              {rows.map((row, rowIndex) => (
                <tr key={row.index} data-binding-index={row.index}>
                  {rowIndex === 0 && (
                    <th
                      scope={selectionMode ? 'row' : 'rowgroup'}
                      rowSpan={rows.length}
                      className={
                        selectionMode ? 'mouse-binding-selector-row' : undefined
                      }
                    >
                      {selectionMode ? row.input : heading}
                    </th>
                  )}
                  <td className="mouse-binding-input-cell">
                    <span>{selectionMode ? heading : row.input}</span>
                    {selectionMode &&
                    row.kind === 'selection' &&
                    row.selection.kind === 'interactive' ? (
                      <div
                        className="mouse-binding-selector-compact"
                        aria-label="場所"
                      >
                        {columns.map((column) => {
                          const stateEntry = row.states.find(
                            ({ columnKey }) => columnKey === column.key,
                          );
                          const state = stateEntry?.state ?? 'unavailable';
                          const conflict = stateEntry?.conflict === true;
                          return (
                            <label
                              key={column.key}
                              data-state={state}
                              data-conflict={conflict ? 'true' : undefined}
                            >
                              <input
                                type="checkbox"
                                aria-label={column.accessibleName}
                                checked={state === 'used'}
                                disabled={state === 'unavailable'}
                                onChange={(event) => {
                                  if (
                                    row.kind === 'selection' &&
                                    row.selection.kind === 'interactive'
                                  )
                                    row.selection.onChange(
                                      column.value,
                                      event.currentTarget.checked,
                                    );
                                }}
                              />
                              {column.accessibleName}
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <AssignmentSummary values={row.summary} />
                    )}
                    {row.kind === 'display' && row.note && (
                      <span className="mouse-binding-other-table">
                        {row.note}
                      </span>
                    )}
                  </td>
                  {columns.map((column) => {
                    const state = row.states.find(
                      ({ columnKey }) => columnKey === column.key,
                    );
                    return (
                      <AssignmentStateCell
                        key={column.key}
                        kind={cellKind}
                        value={column.value}
                        label={column.accessibleName}
                        state={state?.state ?? 'unavailable'}
                        {...(state?.conflict === undefined
                          ? {}
                          : { conflict: state.conflict })}
                        {...(selectionMode &&
                        row.kind === 'selection' &&
                        row.selection.kind === 'interactive'
                          ? { selection: row.selection }
                          : {})}
                      />
                    );
                  })}
                  {!selectionMode && row.kind === 'display' && (
                    <td className="mouse-binding-action-cell">
                      <div className="mouse-binding-row-actions">
                        {row.actions.map((action) => (
                          <button
                            key={action.key}
                            type="button"
                            disabled={action.disabled}
                            aria-label={action.accessibleName}
                            onClick={action.onClick}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    </td>
                  )}
                  {!selectionMode &&
                    row.kind === 'display' &&
                    addAction &&
                    rowIndex === 0 && (
                      <td
                        className="mouse-binding-add-cell"
                        rowSpan={rows.length}
                      >
                        <button
                          type="button"
                          disabled={addAction.disabled}
                          aria-label={addAction.accessibleName}
                          onClick={addAction.onClick}
                        >
                          {addAction.label}
                        </button>
                      </td>
                    )}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {groups.length === 0 && <p>{emptyMessage}</p>}
    </section>
  );
}

function AssignmentColumnHeading({
  column,
  cellKind,
}: Readonly<{
  column: AssignmentColumn;
  cellKind: 'place' | 'scope';
}>) {
  return (
    <th
      data-place={cellKind === 'place' ? 'true' : undefined}
      data-context={cellKind === 'place' ? column.value : undefined}
      data-scope={cellKind === 'scope' ? column.value : undefined}
      scope="col"
      aria-label={column.accessibleName}
      title={column.accessibleName}
    >
      {column.shortLabel}
    </th>
  );
}
