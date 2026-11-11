export function displayBindingKey(key: string): string {
  if (key === ' ') return 'Space';
  return /^[a-z]$/i.test(key) ? key.toUpperCase() : key;
}
