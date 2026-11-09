export type AssignmentColumn = Readonly<{
  key: string;
  value: string;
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

export type AssignmentTableRow = Readonly<{
  index: number;
  input: string;
  summary: readonly string[];
  note?: string;
  states: readonly Readonly<{
    columnKey: string;
    state: 'used' | 'available' | 'unavailable';
  }>[];
  actions: readonly AssignmentTableAction[];
}>;

export type AssignmentTableGroup = Readonly<{
  key: string;
  heading: string;
  rows: readonly AssignmentTableRow[];
  addAction: AssignmentTableAction;
}>;

export type AssignmentChoice<Value extends string = string> = Readonly<{
  value: Value;
  label: string;
}>;
export type AssignmentChoiceGroup<Value extends string = string> = Readonly<{
  key: string;
  heading?: string;
  choices: readonly AssignmentChoice<Value>[];
}>;

export function AssignmentChoiceFieldset<Value extends string>({
  legend,
  groups,
  selected,
  onChange,
}: Readonly<{
  legend?: string;
  groups: readonly AssignmentChoiceGroup<Value>[];
  selected: readonly Value[];
  onChange: (values: readonly Value[]) => void;
}>) {
  const choices = groups.flatMap(({ choices: groupChoices }) => groupChoices);
  const toggle = (value: string, checked: boolean) => {
    onChange(
      checked
        ? choices
            .filter(
              ({ value: choiceValue }) =>
                selected.includes(choiceValue) || choiceValue === value,
            )
            .map(({ value: choiceValue }) => choiceValue)
        : selected.filter((choiceValue) => choiceValue !== value),
    );
  };

  return (
    <fieldset className="mouse-binding-choice-fieldset">
      {legend && <legend>{legend}</legend>}
      {groups.map(({ key, heading, choices: groupChoices }) => (
        <div className="mouse-binding-choice-group" key={key}>
          {heading && <h3>{heading}</h3>}
          {groupChoices.map(({ value, label }) => (
            <label key={value}>
              <input
                type="checkbox"
                checked={selected.includes(value)}
                onChange={(event) => toggle(value, event.currentTarget.checked)}
              />
              {label}
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}

export function AssignmentStateCell({
  kind,
  value,
  label,
  state,
}: Readonly<{
  kind: 'place' | 'scope';
  value: string;
  label: string;
  state: 'used' | 'available' | 'unavailable';
}>) {
  return (
    <td
      data-place={kind === 'place' ? 'true' : undefined}
      data-context={kind === 'place' ? value : undefined}
      data-scope={kind === 'scope' ? value : undefined}
      data-state={state}
      aria-hidden={state === 'unavailable' ? true : undefined}
    >
      {state === 'used' && (
        <>
          <span aria-hidden="true">●</span>
          <span className="visually-hidden">{label}</span>
        </>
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

export function AssignmentTable({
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
}: Readonly<{
  title: string;
  ariaLabel: string;
  className: string;
  firstHeading: string;
  secondHeading: string;
  columns: readonly AssignmentColumn[];
  columnGroups?: readonly Readonly<{
    heading: string | null;
    columnKeys: readonly string[];
  }>[];
  cellKind: 'place' | 'scope';
  groups: readonly AssignmentTableGroup[];
  emptyMessage: string;
  groupAttribute: 'data-action' | 'data-effect';
}>) {
  const groupedHeaders = columnGroups !== undefined;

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
            <col />
            <col />
          </colgroup>
          <thead>
            {groupedHeaders ? (
              <>
                <tr>
                  <th rowSpan={2} scope="col">
                    {firstHeading}
                  </th>
                  <th rowSpan={2} scope="col">
                    {secondHeading}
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
                  <th rowSpan={2} scope="col">
                    編集・削除
                  </th>
                  <th rowSpan={2} scope="col">
                    追加
                  </th>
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
                <th scope="col">{firstHeading}</th>
                <th scope="col">{secondHeading}</th>
                {columns.map((column) => (
                  <AssignmentColumnHeading
                    key={column.key}
                    column={column}
                    cellKind={cellKind}
                  />
                ))}
                <th scope="col">編集・削除</th>
                <th scope="col">追加</th>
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
                    <th scope="rowgroup" rowSpan={rows.length}>
                      {heading}
                    </th>
                  )}
                  <td className="mouse-binding-input-cell">
                    <span>{row.input}</span>
                    <AssignmentSummary values={row.summary} />
                    {row.note && (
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
                      />
                    );
                  })}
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
                  {rowIndex === 0 && (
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
