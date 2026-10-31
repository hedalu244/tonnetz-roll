import { err, ok } from '../../core/model';
import type { FileError, MidiFileOpenPort } from '../../ports';

function readError(): FileError {
  return Object.freeze({
    code: 'ReadFailed',
    message: 'MIDI ファイルを読み込めませんでした。',
  });
}

export function createBrowserMidiFilePort(): MidiFileOpenPort {
  return {
    open() {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.mid,.midi';

        let settled = false;
        const finish = (result: Parameters<typeof resolve>[0]): void => {
          if (settled) return;
          settled = true;
          input.removeEventListener('change', onChange);
          input.removeEventListener('cancel', onCancel);
          input.remove();
          resolve(result);
        };
        const onChange = () => {
          const file = input.files?.item(0);
          if (file === null || file === undefined) {
            finish(ok(null));
            return;
          }
          void file
            .arrayBuffer()
            .then((buffer) => {
              finish(
                ok({
                  name: file.name,
                  bytes: new Uint8Array(buffer),
                }),
              );
            })
            .catch(() => finish(err(readError())));
        };
        const onCancel = () => finish(ok(null));

        input.addEventListener('change', onChange);
        input.addEventListener('cancel', onCancel);
        try {
          if (document.body === null) {
            finish(err(readError()));
            return;
          }
          document.body.append(input);
          input.click();
        } catch {
          finish(err(readError()));
        }
      });
    },
  };
}
