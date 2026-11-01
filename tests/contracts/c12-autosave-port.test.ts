import { describe, expect, test } from 'vitest';
import { createBrowserAutosavePort } from '../../src/adapters/browser-autosave';
import type { AutosaveRecord } from '../../src/ports';

type FakeRequest<T> = {
  result: T;
  onsuccess: IDBRequest<T>['onsuccess'];
  onerror: IDBRequest<T>['onerror'];
};

type FakeTransaction = {
  oncomplete: IDBTransaction['oncomplete'];
  onerror: IDBTransaction['onerror'];
  onabort: IDBTransaction['onabort'];
  objectStore: (name: string) => IDBObjectStore;
  abort: () => void;
};

type FakeOptions = {
  openThrows?: boolean;
  transactionThrows?: boolean;
  readThrows?: boolean;
  writeThrows?: boolean;
  deleteThrows?: boolean;
};

class FakeIndexedDb {
  readonly databaseNames: string[] = [];
  readonly storeNames = new Set<string>();
  readonly records = new Map<string, unknown>();
  readonly options: FakeOptions;

  constructor(options: FakeOptions = {}) {
    this.options = options;
  }

  factory(): IDBFactory {
    return {
      open: (name: string) => {
        this.databaseNames.push(name);
        if (this.options.openThrows) throw new Error('open failed');
        const request = {
          result: this.database(),
          transaction: this.transaction(),
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
          onblocked: null,
        } as unknown as IDBOpenDBRequest;
        queueMicrotask(() => {
          request.onupgradeneeded?.call(
            request,
            new Event('upgradeneeded') as IDBVersionChangeEvent,
          );
          request.onsuccess?.call(request, new Event('success'));
        });
        return request;
      },
    } as unknown as IDBFactory;
  }

  private database(): IDBDatabase {
    const database = {
      objectStoreNames: {
        contains: (name: string) => this.storeNames.has(name),
      },
      createObjectStore: (name: string) => {
        this.storeNames.add(name);
        return {} as IDBObjectStore;
      },
      transaction: () => {
        if (this.options.transactionThrows)
          throw new Error('transaction failed');
        return this.transaction();
      },
      close: () => undefined,
      onversionchange: null,
    };
    return database as unknown as IDBDatabase;
  }

  private transaction(): IDBTransaction {
    const transactionHolder: { current: FakeTransaction | null } = {
      current: null,
    };
    const complete = () => {
      queueMicrotask(() =>
        transactionHolder.current?.oncomplete?.call(
          transactionHolder.current as unknown as IDBTransaction,
          new Event('complete'),
        ),
      );
    };
    const makeRequest = <T>(value: T): IDBRequest<T> => {
      const request: FakeRequest<T> = {
        result: value,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        request.onsuccess?.call(
          request as unknown as IDBRequest<T>,
          new Event('success'),
        );
        complete();
      });
      return request as unknown as IDBRequest<T>;
    };
    const store = {
      get: (key: IDBValidKey) => {
        if (this.options.readThrows) throw new Error('read failed');
        return makeRequest(this.records.get(String(key)));
      },
      put: (value: unknown, key: IDBValidKey) => {
        if (this.options.writeThrows) throw new Error('write failed');
        this.records.set(String(key), value);
        complete();
        return makeRequest(key);
      },
      delete: (key: IDBValidKey) => {
        if (this.options.deleteThrows) throw new Error('delete failed');
        this.records.delete(String(key));
        complete();
        return makeRequest(undefined);
      },
    } as unknown as IDBObjectStore;
    const transaction: FakeTransaction = {
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStore: () => store,
      abort: () => undefined,
    };
    transactionHolder.current = transaction;
    return transaction as unknown as IDBTransaction;
  }
}

describe('C12 browser autosave port', () => {
  test('reads, writes, and clears the current IndexedDB record', async () => {
    const fake = new FakeIndexedDb();
    const port = createBrowserAutosavePort(fake.factory());
    const record: AutosaveRecord = Object.freeze({
      fileName: 'Song.tonnetz.json',
      text: '{"formatVersion":2}',
    });

    expect(await port.read()).toEqual({ ok: true, value: null });
    expect(await port.write(record)).toEqual({ ok: true, value: undefined });
    expect(await port.read()).toEqual({ ok: true, value: record });
    expect(await port.clear()).toEqual({ ok: true, value: undefined });
    expect(await port.read()).toEqual({ ok: true, value: null });
    expect(fake.databaseNames).toEqual(['tonnetz-roll']);
    expect(fake.storeNames).toEqual(new Set(['autosave']));
    expect(fake.records.size).toBe(0);
  });

  test('converts unavailable storage and operation exceptions to Results', async () => {
    const unavailable = await createBrowserAutosavePort(
      new FakeIndexedDb({ openThrows: true }).factory(),
    ).read();
    expect(unavailable).toMatchObject({
      ok: false,
      error: { code: 'StorageUnavailable' },
    });

    const readFailed = await createBrowserAutosavePort(
      new FakeIndexedDb({ readThrows: true }).factory(),
    ).read();
    expect(readFailed).toMatchObject({
      ok: false,
      error: { code: 'ReadFailed' },
    });

    const writePort = createBrowserAutosavePort(
      new FakeIndexedDb({ writeThrows: true }).factory(),
    );
    expect(
      await writePort.write({ fileName: 'Song', text: '{}' }),
    ).toMatchObject({ ok: false, error: { code: 'WriteFailed' } });

    const clearPort = createBrowserAutosavePort(
      new FakeIndexedDb({ deleteThrows: true }).factory(),
    );
    expect(await clearPort.clear()).toMatchObject({
      ok: false,
      error: { code: 'WriteFailed' },
    });

    const transactionFailure = await createBrowserAutosavePort(
      new FakeIndexedDb({ transactionThrows: true }).factory(),
    ).read();
    expect(transactionFailure).toMatchObject({
      ok: false,
      error: { code: 'ReadFailed' },
    });
  });
});
