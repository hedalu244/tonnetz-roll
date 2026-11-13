import type { ReactNode } from 'react';

export function ConflictChoices({
  choices,
  checked,
  onToggle,
}: Readonly<{
  choices: readonly Readonly<{ sourceIndex: number; label: string }>[];
  checked: ReadonlySet<number>;
  onToggle: (sourceIndex: number) => void;
}>) {
  return (
    <div className="mouse-binding-conflict-choices">
      {choices.map(({ sourceIndex, label }) => (
        <label className="mouse-binding-conflict-row" key={sourceIndex}>
          <input
            type="checkbox"
            checked={checked.has(sourceIndex)}
            onChange={() => onToggle(sourceIndex)}
          />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

export function ConflictPanel({
  ariaLabel,
  candidateIntro,
  candidateRows,
  existingIntro,
  existingRows,
  choices,
  checked,
  onToggle,
}: Readonly<{
  ariaLabel: string;
  candidateIntro?: string | undefined;
  candidateRows?: readonly ReactNode[] | undefined;
  existingIntro?: string | undefined;
  existingRows?: readonly ReactNode[] | undefined;
  choices?:
    readonly Readonly<{ sourceIndex: number; label: string }>[] | undefined;
  checked?: ReadonlySet<number> | undefined;
  onToggle?: ((sourceIndex: number) => void) | undefined;
}>) {
  const hasCandidateRows = (candidateRows?.length ?? 0) > 0;
  const hasExistingRows = (existingRows?.length ?? 0) > 0;
  if (!hasCandidateRows && !hasExistingRows) return null;
  return (
    <section className="mouse-binding-conflicts" aria-label={ariaLabel}>
      {hasCandidateRows && (
        <div className="mouse-binding-conflict-group">
          {candidateIntro && <p role="status">{candidateIntro}</p>}
          <ul className="mouse-binding-conflict-list">{candidateRows}</ul>
        </div>
      )}
      {hasExistingRows && (
        <div className="mouse-binding-conflict-group">
          {existingIntro && <p role="status">{existingIntro}</p>}
          <ul className="mouse-binding-conflict-list">{existingRows}</ul>
        </div>
      )}
      {hasExistingRows &&
        choices &&
        checked &&
        onToggle &&
        choices.length > 0 && (
          <ConflictChoices
            choices={choices}
            checked={checked}
            onToggle={onToggle}
          />
        )}
    </section>
  );
}
