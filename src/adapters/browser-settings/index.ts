import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type { ConfigStorageError, ConfigStoragePort } from '../../ports';

const SETTINGS_KEY = 'tonnetz-roll.settings';

function storageError(
  code: ConfigStorageError['code'],
  message: string,
): ConfigStorageError {
  return Object.freeze({ code, message });
}

export function createBrowserSettingsPort(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): ConfigStoragePort {
  const getStorage = (): Pick<Storage, 'getItem' | 'setItem'> =>
    storage ?? window.localStorage;

  return {
    async read(): Promise<Result<unknown, ConfigStorageError>> {
      let target: Pick<Storage, 'getItem' | 'setItem'>;
      try {
        target = getStorage();
      } catch {
        return err(
          storageError(
            'StorageUnavailable',
            'ブラウザーの設定保存領域を利用できません。',
          ),
        );
      }
      let value: string | null;
      try {
        value = target.getItem(SETTINGS_KEY);
      } catch {
        return err(storageError('ReadFailed', '設定を読み込めませんでした。'));
      }
      if (value === null) return ok(undefined);
      try {
        return ok(JSON.parse(value) as unknown);
      } catch {
        return err(
          storageError('ReadFailed', '保存された設定の形式が不正です。'),
        );
      }
    },

    async write(config: unknown): Promise<Result<void, ConfigStorageError>> {
      let target: Pick<Storage, 'getItem' | 'setItem'>;
      try {
        target = getStorage();
      } catch {
        return err(
          storageError(
            'StorageUnavailable',
            'ブラウザーの設定保存領域を利用できません。',
          ),
        );
      }
      try {
        const value = JSON.stringify(config);
        if (value === undefined)
          return err(
            storageError('WriteFailed', '設定を保存できませんでした。'),
          );
        target.setItem(SETTINGS_KEY, value);
        return ok(undefined);
      } catch {
        return err(storageError('WriteFailed', '設定を保存できませんでした。'));
      }
    },
  };
}
