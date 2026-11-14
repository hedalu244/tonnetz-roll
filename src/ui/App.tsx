import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type { EditorController } from '../application/interaction';
import type {
  AppearanceProfiles,
  Keymap,
  MousePreferences,
  LayoutPreferences,
  PitchClassPreset,
  PitchClassPresetParams,
  PointerClickLengthVariants,
  ThemePresets,
  ViewConfig,
} from '../application/config';
import { pointerBindingKeys as getPointerBindingKeys } from '../application/config';
import { editorMinimumWidth } from '../application/editor';
import { EditorView } from './EditorView';
import { TrackPanel } from './TrackPanel';
import { LayoutSplitter } from './LayoutSplitter';
import { ScrollBar } from './ScrollBar';
import { useElementSize } from './useElementSize';
import { useShortcuts } from './useShortcuts';
import { AppearanceDialog } from './AppearanceDialog';
import type { AppearanceUiRanges } from './AppearanceDialog';
import { themeToCssVariables } from './theme';
import { OperationSettingsDialog } from './OperationSettingsDialog';
import { FileMenu } from './toolbar/FileMenu';
import { LayoutMenu } from './toolbar/LayoutMenu';
import { MidiInputControl } from './toolbar/MidiInputControl';
import { TransportControls } from './toolbar/TransportControls';
import { TimeMapControls } from './toolbar/TimeMapControls';
import { ViewControls } from './toolbar/ViewControls';
import { Notices } from './Notices';
import { ConfirmationDialogs } from './ConfirmationDialogs';
import { useFileDrop } from './useFileDrop';

export type AppSettings = Readonly<{
  viewConfig: ViewConfig;
  wheelLinePx: number;
  defaultPitchClassPreset: PitchClassPreset;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: AppearanceProfiles;
  themePresets: ThemePresets;
  appearanceUiRanges: AppearanceUiRanges;
  meterDenominators: readonly number[];
  defaultKeymap: Keymap;
  defaultMouse: MousePreferences;
  defaultClickLengths: PointerClickLengthVariants;
  defaultLayout: LayoutPreferences;
}>;

export type AppProps = Readonly<{
  controller: EditorController;
  settings: AppSettings;
}>;

export function App({ controller, settings }: AppProps) {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { ref, size } = useElementSize<HTMLDivElement>();
  const [appearanceDialogOpen, setAppearanceDialogOpen] = useState(false);
  const [operationSettingsOpen, setOperationSettingsOpen] = useState(false);
  const onIntent = controller.dispatch;
  const { fileDragActive, onDragEnter, onDragOver, onDragLeave, onDrop } =
    useFileDrop(onIntent);
  const mouseBindingKeys = useMemo(
    () =>
      getPointerBindingKeys(
        snapshot.mouse.bindings,
        snapshot.mouse.gestureModifiers,
      ),
    [snapshot.mouse.bindings, snapshot.mouse.gestureModifiers],
  );
  const growLimitPx = Math.max(
    0,
    snapshot.scene.geometry.layout.roll.width -
      settings.viewConfig.rollMinWidthPx,
  );
  const velocityGrowLimitPx = Math.max(
    0,
    snapshot.scene.geometry.layout.roll.height -
      settings.viewConfig.rollMinHeightPx,
  );
  const frameMinimumWidth = editorMinimumWidth(
    settings.viewConfig,
    snapshot.layoutPreferences,
  );

  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(
      themeToCssVariables(snapshot.appearance),
    )) {
      document.documentElement.style.setProperty(name, value);
    }
  }, [snapshot.appearance]);

  useEffect(() => {
    onIntent({ type: 'resize', size });
  }, [onIntent, size]);

  const { getPointerKeys, discardDeferredShortcuts } = useShortcuts({
    keymap: snapshot.keymap,
    pointerBindingKeys: mouseBindingKeys,
    onIntent,
    gestureActive: snapshot.gestureActive,
  });

  useEffect(() => {
    const stop = () => onIntent({ type: 'app-hidden' });
    const stopWhenHidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stopWhenHidden);
    };
  }, [onIntent]);

  useEffect(() => {
    document.title = `${snapshot.fileName}${snapshot.dirty ? ' *' : ''} - Tonnetz Roll`;
  }, [snapshot.dirty, snapshot.fileName]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!snapshot.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [snapshot.dirty]);

  return (
    <main
      className={`app-shell${fileDragActive ? ' app-shell--file-dragging' : ''}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="toolbar">
        <h1>Tonnetz Roll</h1>
        <div className="toolbar-controls">
          <button type="button" onClick={() => setAppearanceDialogOpen(true)}>
            配色
          </button>
          <button
            type="button"
            data-testid="operation-settings-open"
            onClick={() => {
              if (!snapshot.gestureActive) setOperationSettingsOpen(true);
            }}
          >
            操作設定
          </button>
          <LayoutMenu
            snapshot={snapshot}
            defaultLayout={settings.defaultLayout}
            onIntent={onIntent}
          />
          <FileMenu snapshot={snapshot} onIntent={onIntent} />
          <MidiInputControl snapshot={snapshot} onIntent={onIntent} />
          <TransportControls snapshot={snapshot} onIntent={onIntent} />
          <TimeMapControls
            snapshot={snapshot}
            meterDenominators={settings.meterDenominators}
            onIntent={onIntent}
          />
          <ViewControls
            snapshot={snapshot}
            zoomButtonFactor={settings.viewConfig.zoomButtonFactor}
            onIntent={onIntent}
          />
        </div>
      </header>
      <Notices snapshot={snapshot} onIntent={onIntent} />
      <ConfirmationDialogs snapshot={snapshot} onIntent={onIntent} />
      <AppearanceDialog
        open={appearanceDialogOpen}
        appearance={snapshot.appearance}
        pitchClassPresetParams={settings.pitchClassPresetParams}
        defaultPitchClassPreset={settings.defaultPitchClassPreset}
        appearancePresets={settings.appearancePresets}
        themePresets={settings.themePresets}
        appearanceUiRanges={settings.appearanceUiRanges}
        onIntent={onIntent}
        onClose={() => setAppearanceDialogOpen(false)}
      />
      <OperationSettingsDialog
        open={operationSettingsOpen}
        keymap={snapshot.keymap}
        defaultKeymap={settings.defaultKeymap}
        mouse={snapshot.mouse}
        appearance={snapshot.appearance}
        trackColor={
          snapshot.trackRows.find(({ editTarget }) => editTarget)
            ?.resolvedColor ?? null
        }
        defaultMouse={settings.defaultMouse}
        defaultClickLengths={settings.defaultClickLengths}
        gestureActive={snapshot.gestureActive}
        onIntent={onIntent}
        onClose={() => setOperationSettingsOpen(false)}
      />
      <div className="editor-workspace">
        <TrackPanel
          rows={snapshot.trackRows}
          trackDrag={snapshot.trackDrag}
          renamingTrackId={snapshot.renamingTrackId}
          width={snapshot.layoutPreferences.trackPanelWidthPx}
          minWidth={settings.viewConfig.trackPanelMinWidthPx}
          collapsedWidth={settings.viewConfig.trackPanelCollapsedWidthPx}
          growLimitPx={growLimitPx}
          keyboardStepPx={settings.viewConfig.layoutKeyboardStepPx}
          gestureActive={snapshot.gestureActive}
          colorPickerRanges={settings.appearanceUiRanges}
          pasteToSourceTrack={snapshot.editor.session.pasteToSourceTrack}
          getPointerKeys={getPointerKeys}
          onPointerInputUsed={discardDeferredShortcuts}
          onIntent={onIntent}
        />
        <div
          className="editor-frame"
          ref={ref}
          style={{ minWidth: frameMinimumWidth }}
        >
          <EditorView
            scene={snapshot.scene}
            contextMenu={snapshot.contextMenu}
            gestureActive={snapshot.gestureActive}
            wheelLinePx={settings.wheelLinePx}
            getPointerKeys={getPointerKeys}
            onPointerInputUsed={discardDeferredShortcuts}
            onIntent={onIntent}
            selectionCount={snapshot.editor.session.selection.length}
            canPaste={snapshot.canPaste}
          />
          {snapshot.layoutPreferences.tonnetzVisible && (
            <LayoutSplitter
              area="tonnetz"
              placement={{
                left:
                  snapshot.scene.geometry.layout.tonnetz.x +
                  snapshot.scene.geometry.layout.tonnetz.width,
              }}
              displaySize={snapshot.scene.geometry.layout.tonnetz.width}
              minSize={settings.viewConfig.tonnetzMinWidthPx}
              growLimitPx={growLimitPx}
              keyboardStepPx={settings.viewConfig.layoutKeyboardStepPx}
              gestureActive={snapshot.gestureActive}
              onIntent={onIntent}
            />
          )}
          {snapshot.layoutPreferences.keyboardVisible && (
            <LayoutSplitter
              area="keyboard"
              placement={{
                left:
                  snapshot.scene.geometry.layout.keyboard.x +
                  snapshot.scene.geometry.layout.keyboard.width,
              }}
              displaySize={snapshot.scene.geometry.layout.keyboard.width}
              minSize={settings.viewConfig.keyboardMinWidthPx}
              growLimitPx={Math.min(
                growLimitPx,
                Math.max(
                  0,
                  settings.viewConfig.keyboardMaxWidthPx -
                    snapshot.scene.geometry.layout.keyboard.width,
                ),
              )}
              keyboardStepPx={settings.viewConfig.layoutKeyboardStepPx}
              gestureActive={snapshot.gestureActive}
              onIntent={onIntent}
            />
          )}
          {snapshot.editor.session.velocityLaneVisible && (
            <LayoutSplitter
              area="velocity"
              placement={{
                left: snapshot.scene.geometry.layout.velocity.x,
                top: snapshot.scene.geometry.layout.velocity.y,
                width: snapshot.scene.geometry.layout.velocity.width,
              }}
              displaySize={snapshot.scene.geometry.layout.velocity.height}
              minSize={settings.viewConfig.velocityLaneMinHeightPx}
              growLimitPx={velocityGrowLimitPx}
              keyboardStepPx={settings.viewConfig.layoutKeyboardStepPx}
              gestureActive={snapshot.gestureActive}
              onIntent={onIntent}
            />
          )}
          {snapshot.scene.scroll !== null && (
            <>
              <ScrollBar
                axis="time"
                extent={snapshot.scene.scroll.time}
                rect={snapshot.scene.scroll.timeBar}
                onIntent={onIntent}
              />
              <ScrollBar
                axis="pitch"
                extent={snapshot.scene.scroll.pitch}
                rect={snapshot.scene.scroll.pitchBar}
                onIntent={onIntent}
              />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
