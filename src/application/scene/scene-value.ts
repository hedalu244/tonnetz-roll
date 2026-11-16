export function sameSceneValue(left: unknown, right: unknown): boolean {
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

export function reuseEqualItems<Item, Key>(
  previous: readonly Item[] | null,
  next: readonly Item[],
  keyOf: (item: Item) => Key,
): readonly Item[] {
  if (previous === null)
    return Object.isFrozen(next) ? next : Object.freeze([...next]);
  if (previous.length === 0 || next.length === 0) {
    if (previous.length === next.length) return previous;
    return Object.isFrozen(next) ? next : Object.freeze([...next]);
  }
  const previousByKey = new Map(previous.map((item) => [keyOf(item), item]));
  const reused = next.map((item) => {
    const candidate = previousByKey.get(keyOf(item));
    return candidate !== undefined && sameSceneValue(candidate, item)
      ? candidate
      : item;
  });
  if (
    previous.length === reused.length &&
    reused.every((item, index) => item === previous[index])
  )
    return previous;
  return Object.freeze(reused);
}
