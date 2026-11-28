import type { EditCommand } from '../core/edit';
import type { Tick } from '../core/model';

export function insertedNoteStart(command: EditCommand): Tick | null {
  const commands = command.type === 'compound' ? command.commands : [command];
  let start: Tick | null = null;
  for (const item of commands) {
    if (item.type !== 'insert-notes') continue;
    for (const note of item.notes) {
      if (start === null || note.start < start) start = note.start;
    }
  }
  return start;
}
