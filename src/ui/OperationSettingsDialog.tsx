import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type {
  Keymap,
  MousePreferences,
  OklchValue,
  PointerClickLengthVariants,
  ResolvedAppearance,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { EditingPage, withClickLengthVariant } from './EditingPage';
import { KeyBindingsPage } from './KeyBindingsPage';
import { MouseBindingsPage } from './MouseBindingsPage';
import { NavigationPage } from './NavigationPage';
import { RestoreConfirmDialog } from './RestoreConfirmDialog';

type Props = Readonly<{
  open: boolean;
  keymap: Keymap;
  defaultKeymap: Keymap;
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  defaultClickLengths: PointerClickLengthVariants;
  appearance: ResolvedAppearance;
  trackColor: OklchValue | null;
  gestureActive: boolean;
  barNavigationFromPlaybackHead: boolean;
  seekPlaybackOnHeadMove: boolean;
  playFromInsertedNotes: boolean;
  defaultPlaybackNavigation: Readonly<{
    barNavigationFromPlaybackHead: boolean;
    seekPlaybackOnHeadMove: boolean;
    playFromInsertedNotes: boolean;
  }>;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;
type OperationSettingsPage =
  'key-bindings' | 'mouse-bindings' | 'editing' | 'navigation';

const PAGES: readonly Readonly<{
  id: OperationSettingsPage;
  label: string;
}>[] = [
  { id: 'key-bindings', label: 'キー割当' },
  { id: 'mouse-bindings', label: 'マウス割当' },
  { id: 'editing', label: '編集動作' },
  { id: 'navigation', label: '視点操作' },
];

export const OperationSettingsDialog = memo(function OperationSettingsDialog({
  open,
  keymap,
  defaultKeymap,
  mouse,
  defaultMouse,
  defaultClickLengths,
  appearance,
  trackColor,
  gestureActive,
  barNavigationFromPlaybackHead,
  seekPlaybackOnHeadMove,
  playFromInsertedNotes,
  defaultPlaybackNavigation,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const content = useRef<HTMLDivElement>(null);
  const restoreAllButton = useRef<HTMLButtonElement>(null);
  const consumed = useRef(new Set<string>());
  const [page, setPage] = useState<OperationSettingsPage>('key-bindings');
  const [restoreAllOpen, setRestoreAllOpen] = useState(false);
  const [clickLengthVariants, setClickLengthVariants] = useState(() =>
    withClickLengthVariant(defaultClickLengths, mouse.editing.clickLength),
  );
  const consumeUntilKeyup = useCallback((code: string) => {
    consumed.current.add(code);
  }, []);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code && consumed.current.has(event.code)) {
        if (!event.repeat) {
          consumed.current.delete(event.code);
        } else {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };
    const up = (event: KeyboardEvent) => {
      if (!event.code) return;
      if (consumed.current.has(event.code)) {
        event.preventDefault();
        event.stopPropagation();
        consumed.current.delete(event.code);
      }
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !gestureActive && !element.open) {
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      element.showModal();
    } else if ((!open || gestureActive) && element.open) element.close();
  }, [open, gestureActive]);

  const changePage = (nextPage: OperationSettingsPage) => {
    setPage(nextPage);
    if (content.current) content.current.scrollTop = 0;
  };
  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      nextIndex = (currentIndex + 1) % PAGES.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      nextIndex = (currentIndex + PAGES.length - 1) % PAGES.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = PAGES.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextPage = PAGES[nextIndex];
    if (!nextPage) return;
    changePage(nextPage.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const updateClickLength = (
    clickLength: MousePreferences['editing']['clickLength'],
  ) => {
    setClickLengthVariants((variants) =>
      withClickLengthVariant(variants, clickLength),
    );
    onIntent({ type: 'update-mouse', patch: { editing: { clickLength } } });
  };

  const pageContents = {
    'key-bindings': (
      <KeyBindingsPage
        keymap={keymap}
        defaultKeymap={defaultKeymap}
        scrollContainer={content}
        consumeUntilKeyup={consumeUntilKeyup}
        onIntent={onIntent}
      />
    ),
    'mouse-bindings': (
      <MouseBindingsPage
        mouse={mouse}
        defaultMouse={defaultMouse}
        onIntent={onIntent}
      />
    ),
    editing: (
      <EditingPage
        mouse={mouse}
        defaultMouse={defaultMouse}
        appearance={appearance}
        trackColor={trackColor}
        defaultClickLengths={defaultClickLengths}
        clickLengthVariants={clickLengthVariants}
        barNavigationFromPlaybackHead={barNavigationFromPlaybackHead}
        seekPlaybackOnHeadMove={seekPlaybackOnHeadMove}
        playFromInsertedNotes={playFromInsertedNotes}
        onClickLengthChange={updateClickLength}
        onIntent={onIntent}
      />
    ),
    navigation: (
      <NavigationPage
        mouse={mouse}
        defaultMouse={defaultMouse}
        onIntent={onIntent}
      />
    ),
  };

  return (
    <dialog
      ref={dialog}
      className="operation-settings-dialog"
      aria-labelledby="operation-settings-title"
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        onClose();
        requestAnimationFrame(() => {
          if (opener.current?.isConnected) opener.current.focus();
        });
      }}
    >
      <header className="operation-settings-header">
        <h2 id="operation-settings-title">操作設定</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          閉じる
        </button>
      </header>
      <div
        className="operation-settings-tabs"
        role="tablist"
        aria-label="操作設定のページ"
      >
        {PAGES.map(({ id, label }, index) => (
          <button
            key={id}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            id={`operation-settings-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={page === id}
            aria-controls={`operation-settings-panel-${id}`}
            tabIndex={page === id ? 0 : -1}
            onClick={() => changePage(id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={content} className="operation-settings-content">
        {open &&
          !gestureActive &&
          PAGES.map(({ id }) => (
            <div
              key={id}
              id={`operation-settings-panel-${id}`}
              role="tabpanel"
              aria-labelledby={`operation-settings-tab-${id}`}
              tabIndex={0}
              hidden={page !== id}
            >
              {pageContents[id]}
            </div>
          ))}
      </div>
      <footer className="operation-settings-footer">
        <button
          ref={restoreAllButton}
          type="button"
          onClick={() => setRestoreAllOpen(true)}
        >
          操作設定をすべて既定に戻す
        </button>
      </footer>
      <RestoreConfirmDialog
        open={restoreAllOpen}
        title="操作設定をすべて既定に戻す"
        message="キー割当・マウス割当・編集動作・視点操作をすべて既定に戻します。"
        opener={restoreAllButton}
        onConfirm={() => {
          onIntent({ type: 'update-keymap', patch: defaultKeymap });
          onIntent({ type: 'update-mouse', patch: defaultMouse });
          onIntent({
            type: 'update-playback-navigation',
            patch: {
              barNavigationFromPlaybackHead:
                defaultPlaybackNavigation.barNavigationFromPlaybackHead,
              seekPlaybackOnHeadMove:
                defaultPlaybackNavigation.seekPlaybackOnHeadMove,
              playFromInsertedNotes:
                defaultPlaybackNavigation.playFromInsertedNotes,
            },
          });
          setClickLengthVariants(defaultClickLengths);
        }}
        onClose={() => setRestoreAllOpen(false)}
      />
    </dialog>
  );
});
