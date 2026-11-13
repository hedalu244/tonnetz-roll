import { useRef, useState } from 'react';
import type { DragEventHandler } from 'react';
import type { EditorIntent } from '../application/interaction';

type FileDropHandlers = Readonly<{
  fileDragActive: boolean;
  onDragEnter: DragEventHandler<HTMLElement>;
  onDragOver: DragEventHandler<HTMLElement>;
  onDragLeave: DragEventHandler<HTMLElement>;
  onDrop: DragEventHandler<HTMLElement>;
}>;

export function useFileDrop(
  onIntent: (intent: EditorIntent) => void,
): FileDropHandlers {
  const fileDragDepth = useRef(0);
  const [fileDragActive, setFileDragActive] = useState(false);

  const onDragEnter: DragEventHandler<HTMLElement> = (event) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    fileDragDepth.current += 1;
    setFileDragActive(true);
  };

  const onDragOver: DragEventHandler<HTMLElement> = (event) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onDragLeave: DragEventHandler<HTMLElement> = (event) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
    if (fileDragDepth.current === 0) setFileDragActive(false);
  };

  const onDrop: DragEventHandler<HTMLElement> = (event) => {
    event.preventDefault();
    fileDragDepth.current = 0;
    setFileDragActive(false);
    const file = event.dataTransfer.files.item(0);
    if (file === null) return;
    void file
      .arrayBuffer()
      .then((buffer) => {
        onIntent({
          type: 'open-dropped-file',
          name: file.name,
          bytes: new Uint8Array(buffer),
        });
      })
      .catch(() => {
        onIntent({
          type: 'open-dropped-file',
          name: file.name,
          bytes: new Uint8Array(),
        });
      });
  };

  return {
    fileDragActive,
    onDragEnter,
    onDragOver,
    onDragLeave,
    onDrop,
  };
}
