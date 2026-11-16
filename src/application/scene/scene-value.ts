function sameSceneValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  )
    return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameSceneValue(value, right[index]))
    );
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] &&
        sameSceneValue(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
        ),
    )
  );
}

export function memoizeInput<Input extends object, Value>(
  compute: (input: Input) => Value,
): (input: Input) => Value {
  let hasPrevious = false;
  let previousInput: Input;
  let previousValue: Value;
  return (input) => {
    if (hasPrevious && sameInput(previousInput, input)) return previousValue;
    previousInput = input;
    previousValue = compute(input);
    hasPrevious = true;
    return previousValue;
  };
}

function sameInput<Input extends object>(left: Input, right: Input): boolean {
  if (left === right) return true;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] &&
        Object.is(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
        ),
    )
  );
}

export function createPartSharing<Value>(): (next: Value) => Value {
  let previous: Value | null = null;
  return (next) => {
    const shared = shareParts(previous, next, new WeakMap()) as Value;
    previous = shared;
    return shared;
  };
}

function shareParts(
  previous: unknown,
  next: unknown,
  shared: WeakMap<object, unknown>,
): unknown {
  if (previous === null || sameSceneValue(previous, next)) {
    if (typeof next === 'object' && next !== null)
      shared.set(next, previous === null ? next : previous);
    return previous === null ? next : previous;
  }
  if (
    typeof previous !== 'object' ||
    previous === null ||
    typeof next !== 'object' ||
    next === null
  ) {
    if (typeof next === 'object' && next !== null) shared.set(next, next);
    return next;
  }
  const cached = shared.get(next);
  if (cached !== undefined) return cached;
  if (Array.isArray(previous) || Array.isArray(next)) {
    if (
      !Array.isArray(previous) ||
      !Array.isArray(next) ||
      previous.length !== next.length
    ) {
      shared.set(next, next);
      return next;
    }
    const result = next.map((value, index) =>
      shareParts(previous[index], value, shared),
    );
    const frozen = Object.freeze(result);
    shared.set(next, frozen);
    return frozen;
  }
  const previousRecord = previous as Record<string, unknown>;
  const nextRecord = next as Record<string, unknown>;
  const previousKeys = Object.keys(previousRecord);
  const nextKeys = Object.keys(nextRecord);
  if (
    previousKeys.length !== nextKeys.length ||
    previousKeys.some((key, index) => key !== nextKeys[index])
  ) {
    shared.set(next, next);
    return next;
  }
  const result = Object.fromEntries(
    nextKeys.map((key) => [
      key,
      shareParts(previousRecord[key], nextRecord[key], shared),
    ]),
  );
  const frozen = Object.freeze(result);
  shared.set(next, frozen);
  return frozen;
}

export function reuseItemReferences<Item>(
  previous: readonly Item[] | null,
  next: readonly Item[],
): readonly Item[] {
  if (
    previous !== null &&
    previous.length === next.length &&
    next.every((item, index) => item === previous[index])
  )
    return previous;
  return Object.isFrozen(next) ? next : Object.freeze([...next]);
}

export function createItemReuse<Item, Key>(
  keyOf: (item: Item) => Key,
): (items: readonly Item[]) => readonly Item[] {
  let previousInput: readonly Item[] | null = null;
  let previousItems: readonly Item[] | null = null;
  return (items) => {
    if (items === previousInput && previousItems !== null) return previousItems;
    if (previousItems === null) {
      const result = reuseItemReferences(null, items);
      previousInput = items;
      previousItems = result;
      return result;
    }
    const previousByKey = new Map(
      previousItems.map((item) => [keyOf(item), item]),
    );
    const reused = items.map((item) => {
      const key = keyOf(item);
      const candidate = previousByKey.get(key);
      return candidate !== undefined && sameSceneValue(candidate, item)
        ? candidate
        : item;
    });
    const result = reuseItemReferences(previousItems, reused);
    previousInput = items;
    previousItems = result;
    return result;
  };
}
