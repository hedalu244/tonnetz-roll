import { err } from '../values';
import type { Result, ValidationIssue, ValidationIssueCode } from '../types';

type ObjectRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function addIssue(
  issues: ValidationIssue[],
  path: string,
  code: ValidationIssueCode,
  message: string,
): void {
  issues.push({ path, code, message });
}

export function issueResult(
  issues: readonly ValidationIssue[],
): Result<never, readonly ValidationIssue[]> {
  return err(Object.freeze(issues.map((issue) => Object.freeze(issue))));
}

export function readRecord(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  message: string,
  issues: ValidationIssue[],
): ObjectRecord {
  if (!isRecord(value)) {
    addIssue(issues, path, code, message);
    return {};
  }

  return value;
}

export function readArray(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  message: string,
  issues: ValidationIssue[],
): readonly unknown[] {
  if (!Array.isArray(value)) {
    addIssue(issues, path, code, message);
    return [];
  }

  return value;
}

export function readString(
  value: unknown,
  path: string,
  invalidCode: ValidationIssueCode,
  emptyCode: ValidationIssueCode,
  label: string,
  issues: ValidationIssue[],
): string {
  if (typeof value !== 'string') {
    addIssue(
      issues,
      path,
      invalidCode,
      `${label} は文字列である必要があります。`,
    );
    return '';
  }
  if (value.length === 0) {
    addIssue(issues, path, emptyCode, `${label} は空にできません。`);
  }

  return value;
}

export function readSafeInteger(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  label: string,
  issues: ValidationIssue[],
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    addIssue(issues, path, code, `${label} は安全な整数である必要があります。`);
    return 0;
  }

  return value;
}
