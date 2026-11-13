import type { ConfigIssue } from './config';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function issue(
  path: string,
  code: ConfigIssue['code'],
  message: string,
): ConfigIssue {
  return Object.freeze({ path, code, message });
}

export function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  diagnostics: ConfigIssue[],
): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      diagnostics.push(
        issue(
          path === '' ? key : `${path}.${key}`,
          'UnknownKey',
          '未知の設定項目を無視しました。',
        ),
      );
}
