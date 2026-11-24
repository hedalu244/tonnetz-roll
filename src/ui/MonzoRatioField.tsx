import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
} from 'react';
import { formatMonzoRatio, parseMonzoRatio } from '../application/config';
import type { PythagoreanMonzo } from '../core/model';

export type MonzoRatioFieldHandle = Readonly<{ commit: () => void }>;

type Props = Readonly<{
  label: string;
  displayLabel: string;
  value: PythagoreanMonzo | null;
  clearAfterCommit?: boolean;
  commitOnBlur?: boolean;
  keepInvalidDraft?: boolean;
  onCommit: (value: PythagoreanMonzo) => void;
}>;

export const MonzoRatioField = forwardRef<MonzoRatioFieldHandle, Props>(
  function MonzoRatioField(
    {
      label,
      displayLabel,
      value,
      clearAfterCommit = false,
      commitOnBlur = true,
      keepInvalidDraft = false,
      onCommit,
    },
    ref,
  ) {
    const [draft, setDraft] = useState(() =>
      value === null ? '' : formatMonzoRatio(value),
    );
    const [invalid, setInvalid] = useState(false);

    useEffect(() => {
      setDraft(value === null ? '' : formatMonzoRatio(value));
      setInvalid(false);
    }, [value]);

    const commit = useCallback((): void => {
      const parsed = parseMonzoRatio(draft);
      if (!parsed.ok) {
        if (!keepInvalidDraft)
          setDraft(value === null ? '' : formatMonzoRatio(value));
        setInvalid(true);
        return;
      }
      if (
        value === null ||
        parsed.value.two !== value.two ||
        parsed.value.three !== value.three
      )
        onCommit(parsed.value);
      setDraft(
        clearAfterCommit ? '' : value === null ? '' : formatMonzoRatio(value),
      );
      setInvalid(false);
    }, [clearAfterCommit, draft, keepInvalidDraft, onCommit, value]);

    useImperativeHandle(ref, () => ({ commit }), [commit]);

    return (
      <label className="appearance-number-field tonnetz-shape-ratio-field">
        <span>{displayLabel}</span>
        <input
          aria-label={label}
          aria-invalid={invalid || undefined}
          type="text"
          inputMode="text"
          value={draft}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setInvalid(false);
          }}
          onBlur={commitOnBlur ? commit : undefined}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (commitOnBlur) event.currentTarget.blur();
            else commit();
          }}
        />
      </label>
    );
  },
);
