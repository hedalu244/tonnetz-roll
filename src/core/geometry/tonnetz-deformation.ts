export function isTonnetzStretch(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isTonnetzShear(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
