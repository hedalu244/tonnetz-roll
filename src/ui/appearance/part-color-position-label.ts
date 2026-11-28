import type { PartColorPosition } from '../../application/config';

export function partColorPositionLabel(position: PartColorPosition): string {
  if (position.target === 'keyboard' || position.target === 'tonnetz')
    return `${position.keyShape === 'white' ? '白鍵' : '黒鍵'}・${position.scale === 'inScale' ? 'スケール内' : 'スケール外'}`;
  if (position.target === 'background')
    return position.scale === 'inScale' ? 'スケール内' : 'スケール外';
  return '';
}
