import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type { AutosaveError, AutosavePort, AutosaveRecord } from '../../ports';

const DATABASE_NAME = 'tonnetz-roll';
const STORE_NAME = 'autosave';
const RECORD_KEY = 'current';

function autosaveError(
  code: AutosaveError['code'],
  message: string,
): AutosaveError {
  return Object.freeze({ code, message });
}

function isAutosaveRecord(value: unknown): value is AutosaveRecord {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'fileName' in value &&
    typeof value.fileName === 'string' &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

export function createBrowserAutosavePort(factory?: IDBFactory): AutosavePort {
  let databasePromise: Promise<Result<IDBDatabase, AutosaveError>> | null =
    null;

  function openDatabase(): Promise<Result<IDBDatabase, AutosaveError>> {
    if (databasePromise !== null) return databasePromise;

    const opening = new Promise<Result<IDBDatabase, AutosaveError>>(
      (resolve) => {
        let target: IDBFactory;
        try {
          target = factory ?? window.indexedDB;
        } catch {
          resolve(
            err(
              autosaveError(
                'StorageUnavailable',
                'ブラウザーの自動保存領域を利用できません。',
              ),
            ),
          );
          return;
        }
        if (target === undefined) {
          resolve(
            err(
              autosaveError(
                'StorageUnavailable',
                'ブラウザーの自動保存領域を利用できません。',
              ),
            ),
          );
          return;
        }

        let request: IDBOpenDBRequest;
        try {
          request = target.open(DATABASE_NAME, 1);
        } catch {
          resolve(
            err(
              autosaveError(
                'StorageUnavailable',
                'ブラウザーの自動保存領域を開けませんでした。',
              ),
            ),
          );
          return;
        }

        request.onupgradeneeded = () => {
          try {
            const database = request.result;
            if (!database.objectStoreNames.contains(STORE_NAME))
              database.createObjectStore(STORE_NAME);
          } catch {
            try {
              request.transaction?.abort();
            } catch {
              resolve(
                err(
                  autosaveError(
                    'StorageUnavailable',
                    'ブラウザーの自動保存領域を開けませんでした。',
                  ),
                ),
              );
            }
          }
        };
        request.onsuccess = () => {
          try {
            const database = request.result;
            database.onversionchange = () => {
              try {
                database.close();
              } catch {
                return;
              }
              databasePromise = null;
            };
            resolve(ok(database));
          } catch {
            databasePromise = null;
            resolve(
              err(
                autosaveError(
                  'StorageUnavailable',
                  'ブラウザーの自動保存領域を開けませんでした。',
                ),
              ),
            );
          }
        };
        request.onerror = () => {
          resolve(
            err(
              autosaveError(
                'StorageUnavailable',
                'ブラウザーの自動保存領域を開けませんでした。',
              ),
            ),
          );
        };
        request.onblocked = () => {
          resolve(
            err(
              autosaveError(
                'StorageUnavailable',
                'ブラウザーの自動保存領域を開けませんでした。',
              ),
            ),
          );
        };
      },
    ).catch(() =>
      err(
        autosaveError(
          'StorageUnavailable',
          'ブラウザーの自動保存領域を開けませんでした。',
        ),
      ),
    );
    databasePromise = opening;
    return opening;
  }

  return {
    async read(): Promise<Result<AutosaveRecord | null, AutosaveError>> {
      const opened = await openDatabase();
      if (!opened.ok) return opened;
      try {
        const transaction = opened.value.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).get(RECORD_KEY);
        return await new Promise((resolve) => {
          let value: unknown;
          request.onsuccess = () => {
            try {
              value = request.result;
            } catch {
              resolve(
                err(
                  autosaveError(
                    'ReadFailed',
                    '自動保存を読み込めませんでした。',
                  ),
                ),
              );
            }
          };
          request.onerror = () => {
            resolve(
              err(
                autosaveError('ReadFailed', '自動保存を読み込めませんでした。'),
              ),
            );
          };
          transaction.oncomplete = () => {
            try {
              if (value === undefined || value === null) {
                resolve(ok(null));
              } else if (isAutosaveRecord(value)) {
                resolve(ok(Object.freeze({ ...value })));
              } else {
                resolve(
                  err(
                    autosaveError(
                      'ReadFailed',
                      '保存された自動保存データの形式が不正です。',
                    ),
                  ),
                );
              }
            } catch {
              resolve(
                err(
                  autosaveError(
                    'ReadFailed',
                    '自動保存を読み込めませんでした。',
                  ),
                ),
              );
            }
          };
          transaction.onerror = () => {
            resolve(
              err(
                autosaveError('ReadFailed', '自動保存を読み込めませんでした。'),
              ),
            );
          };
          transaction.onabort = () => {
            resolve(
              err(
                autosaveError('ReadFailed', '自動保存を読み込めませんでした。'),
              ),
            );
          };
        });
      } catch {
        return err(
          autosaveError('ReadFailed', '自動保存を読み込めませんでした。'),
        );
      }
    },

    async write(record: AutosaveRecord): Promise<Result<void, AutosaveError>> {
      const opened = await openDatabase();
      if (!opened.ok) return opened;
      try {
        const transaction = opened.value.transaction(STORE_NAME, 'readwrite');
        transaction
          .objectStore(STORE_NAME)
          .put(
            Object.freeze({ fileName: record.fileName, text: record.text }),
            RECORD_KEY,
          );
        return await new Promise((resolve) => {
          transaction.oncomplete = () => resolve(ok(undefined));
          transaction.onerror = () =>
            resolve(
              err(
                autosaveError(
                  'WriteFailed',
                  '自動保存を書き込めませんでした。',
                ),
              ),
            );
          transaction.onabort = () =>
            resolve(
              err(
                autosaveError(
                  'WriteFailed',
                  '自動保存を書き込めませんでした。',
                ),
              ),
            );
        });
      } catch {
        return err(
          autosaveError('WriteFailed', '自動保存を書き込めませんでした。'),
        );
      }
    },

    async clear(): Promise<Result<void, AutosaveError>> {
      const opened = await openDatabase();
      if (!opened.ok) return opened;
      try {
        const transaction = opened.value.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).delete(RECORD_KEY);
        return await new Promise((resolve) => {
          transaction.oncomplete = () => resolve(ok(undefined));
          transaction.onerror = () =>
            resolve(
              err(
                autosaveError(
                  'WriteFailed',
                  '自動保存を消去できませんでした。',
                ),
              ),
            );
          transaction.onabort = () =>
            resolve(
              err(
                autosaveError(
                  'WriteFailed',
                  '自動保存を消去できませんでした。',
                ),
              ),
            );
        });
      } catch {
        return err(
          autosaveError('WriteFailed', '自動保存を消去できませんでした。'),
        );
      }
    },
  };
}
