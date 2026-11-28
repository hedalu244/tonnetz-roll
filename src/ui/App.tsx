import {
  useCallback,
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
  LayoutSizeKey,
  PitchClassPreset,
  PitchClassPresetParams,
  PointerClickLengthVariants,
  ThemePresets,
  ViewConfig,
  TonnetzShape,
  TonnetzShapePresets,
  TonnetzDisplayPreferences,
  SoundPreferences,
  TonnetzDeformation,
} from '../application/config';
import { pointerBindingKeys as getPointerBindingKeys } from '../application/config';
import {
  columnDisplays,
  editorMinimumWidth,
  layoutResizeRange,
  velocityLaneDisplay,
} from '../application/editor';
import { EditorView } from './EditorView';
import { AreaHeaders } from './AreaHeaders';
import { TrackPanel } from './TrackPanel';
import { LayoutSplitter } from './LayoutSplitter';
import type { SplitterLine } from './LayoutSplitter';
import { ScrollBar } from './ScrollBar';
import { useElementSize } from './useElementSize';
import { useShortcuts } from './useShortcuts';
import { AppearanceDialog } from './AppearanceDialog';
import { SoundDialog } from './SoundDialog';
import { TonnetzShapeDialog } from './TonnetzShapeDialog';
import type { AppearanceUiRanges } from './AppearanceDialog';
import { themeToCssVariables } from './theme';
import { OperationSettingsDialog } from './OperationSettingsDialog';
import { FileMenu } from './toolbar/FileMenu';
import { LayoutMenu } from './toolbar/LayoutMenu';
import { DeviceMenu } from './toolbar/DeviceMenu';
import { SettingsMenu } from './toolbar/SettingsMenu';
import { EditControls } from './toolbar/EditControls';
import { TransportControls } from './toolbar/TransportControls';
import {
  EditHeadStatus,
  HeadAfterInsertControl,
} from './toolbar/HeadAfterInsertControl';
import { GridControls } from './toolbar/GridControls';
import { ZoomControls } from './toolbar/ZoomControls';
import { TimelinePointDialog } from './TimelinePointDialog';
import { Notices } from './Notices';
import { ConfirmationDialogs } from './ConfirmationDialogs';
import { useFileDrop } from './useFileDrop';
import { useBrowserContextMenuGuard } from './browserContextMenuGuard';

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
  defaultPlaybackNavigation: Readonly<{
    barNavigationFromPlaybackHead: boolean;
    seekPlaybackOnHeadMove: boolean;
    playFromInsertedNotes: boolean;
  }>;
  defaultClickLengths: PointerClickLengthVariants;
  defaultLayout: LayoutPreferences;
  defaultTonnetzShape: TonnetzShape;
  defaultTonnetzDisplay: TonnetzDisplayPreferences;
  defaultTonnetzDeformation: TonnetzDeformation;
  tonnetzShapePresets: TonnetzShapePresets;
  tonnetzControlRanges: Readonly<{
    axisPosition: Readonly<{ min: number; max: number; step: number }>;
    nodeSize: Readonly<{ min: number; max: number; step: number }>;
    ringWidthRatio: Readonly<{ min: number; max: number; step: number }>;
    labelFontRatio: Readonly<{ min: number; max: number; step: number }>;
    labelMinFontPx: Readonly<{ min: number; max: number; step: number }>;
    stretch: Readonly<{ min: number; max: number; step: number }>;
    shear: Readonly<{ min: number; max: number; step: number }>;
  }>;
  defaultSound: SoundPreferences;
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
  const [shapeDialogOpen, setShapeDialogOpen] = useState(false);
  const onShapeOpen = useCallback(() => setShapeDialogOpen(true), []);
  const onShapeClose = useCallback(() => setShapeDialogOpen(false), []);
  const [operationSettingsOpen, setOperationSettingsOpen] = useState(false);
  const [soundDialogOpen, setSoundDialogOpen] = useState(false);
  const onAppearanceOpen = useCallback(() => setAppearanceDialogOpen(true), []);
  const onOperationSettingsOpen = useCallback(
    () => setOperationSettingsOpen(true),
    [],
  );
  const onSoundOpen = useCallback(() => setSoundDialogOpen(true), []);
  const onAppearanceClose = useCallback(
    () => setAppearanceDialogOpen(false),
    [],
  );
  const onOperationSettingsClose = useCallback(
    () => setOperationSettingsOpen(false),
    [],
  );
  const onSoundClose = useCallback(() => setSoundDialogOpen(false), []);
  const onIntent = controller.dispatch;
  const { fileDragActive, onDragEnter, onDragOver, onDragLeave, onDrop } =
    useFileDrop(onIntent);
  useBrowserContextMenuGuard();
  const mouseBindingKeys = useMemo(
    () =>
      getPointerBindingKeys(
        snapshot.mouse.bindings,
        snapshot.mouse.gestureModifiers,
      ),
    [snapshot.mouse.bindings, snapshot.mouse.gestureModifiers],
  );
  const areas = snapshot.scene.geometry.layout;
  const columns = columnDisplays(snapshot.layoutPreferences);
  const velocityLane = velocityLaneDisplay(snapshot.editor.session);
  const splitter = (
    sizeKey: LayoutSizeKey,
    displaySize: number,
    line: SplitterLine,
  ) => (
    <LayoutSplitter
      key={sizeKey}
      sizeKey={sizeKey}
      line={line}
      displaySize={displaySize}
      range={layoutResizeRange(
        settings.viewConfig,
        areas,
        sizeKey,
        displaySize,
      )}
      hitSizePx={settings.viewConfig.layoutSplitterHitPx}
      keyboardStepPx={settings.viewConfig.layoutKeyboardStepPx}
      gestureActive={snapshot.gestureActive}
      onIntent={onIntent}
    />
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

  useLayoutEffect(() => {
    // resizeの再描画をブラウザの描画前に済ませる。
    onIntent({ type: 'resize', size });
  }, [onIntent, size]);

  const { getPointerKeys, discardDeferredShortcuts } = useShortcuts({
    keymap: snapshot.keymap,
    pointerBindingKeys: mouseBindingKeys,
    onIntent,
    gestureActive: snapshot.gestureActive,
  });

  useEffect(() => {
    const blur = () => onIntent({ type: 'app-blurred' });
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('blur', blur);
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
        <h1 className="visually-hidden">Tonnetz Roll</h1>
        <div className="toolbar-group" role="group" aria-label="メニュー">
          <FileMenu
            keymap={snapshot.keymap}
            loading={snapshot.loading}
            onIntent={onIntent}
          />
          <DeviceMenu
            input={snapshot.midiInput}
            output={snapshot.midiOutput}
            sound={snapshot.sound}
            soundDestination={snapshot.soundDestination}
            onIntent={onIntent}
          />
          <LayoutMenu
            trackPanelVisible={snapshot.layoutPreferences.trackPanelVisible}
            tonnetzVisible={snapshot.layoutPreferences.tonnetzVisible}
            keyboardVisible={snapshot.layoutPreferences.keyboardVisible}
            velocityLaneVisible={snapshot.editor.session.velocityLaneVisible}
            tempoLaneVisible={snapshot.layoutPreferences.tempoLaneVisible}
            meterLaneVisible={snapshot.layoutPreferences.meterLaneVisible}
            scaleLaneVisible={snapshot.layoutPreferences.scaleLaneVisible}
            defaultLayout={settings.defaultLayout}
            onIntent={onIntent}
          />
          <SettingsMenu
            gestureActive={snapshot.gestureActive}
            onAppearanceOpen={onAppearanceOpen}
            onOperationSettingsOpen={onOperationSettingsOpen}
            onSoundOpen={onSoundOpen}
            onTonnetzSettingsOpen={onShapeOpen}
          />
        </div>
        <div className="toolbar-group" role="group" aria-label="編集">
          <EditControls
            keymap={snapshot.keymap}
            canUndo={snapshot.canUndo}
            canRedo={snapshot.canRedo}
            onIntent={onIntent}
          />
        </div>
        <div className="toolbar-group" role="group" aria-label="再生">
          <TransportControls
            keymap={snapshot.keymap}
            playing={snapshot.playing}
            recording={snapshot.recording}
            loopEnabled={snapshot.editor.session.loopEnabled}
            metronomeEnabled={snapshot.editor.session.metronomeEnabled}
            followPlayback={snapshot.followPlayback}
            followPlaybackPreference={snapshot.editor.session.followPlayback}
            onIntent={onIntent}
          />
        </div>
        <div className="toolbar-group" role="group" aria-label="入力">
          <div className="toolbar-cluster">
            <EditHeadStatus label={snapshot.scene.editHead.label} />
            <HeadAfterInsertControl
              headAfterInsert={snapshot.editor.session.headAfterInsert}
              onIntent={onIntent}
            />
          </div>
          <GridControls
            keymap={snapshot.keymap}
            snapEnabled={snapshot.editor.session.snapEnabled}
            grid={snapshot.editor.session.grid}
            onIntent={onIntent}
          />
        </div>
        <div className="toolbar-group" role="group" aria-label="ズーム">
          <ZoomControls
            keymap={snapshot.keymap}
            editHeadX={snapshot.scene.editHead.x}
            rollY={snapshot.scene.geometry.layout.roll.y}
            rollHeight={snapshot.scene.geometry.layout.roll.height}
            zoomButtonFactor={settings.viewConfig.zoomButtonFactor}
            onIntent={onIntent}
          />
        </div>
      </header>
      <Notices notices={snapshot.notices} onIntent={onIntent} />
      <ConfirmationDialogs
        pendingReplace={snapshot.pendingReplace}
        pendingPasteUnlock={snapshot.pendingPasteUnlock}
        onIntent={onIntent}
      />
      <AppearanceDialog
        open={appearanceDialogOpen}
        appearance={snapshot.appearance}
        pitchClassPresetParams={settings.pitchClassPresetParams}
        defaultPitchClassPreset={settings.defaultPitchClassPreset}
        appearancePresets={settings.appearancePresets}
        themePresets={settings.themePresets}
        appearanceUiRanges={settings.appearanceUiRanges}
        onIntent={onIntent}
        onClose={onAppearanceClose}
      />
      <OperationSettingsDialog
        open={operationSettingsOpen}
        keymap={snapshot.keymap}
        defaultKeymap={settings.defaultKeymap}
        mouse={snapshot.mouse}
        appearance={snapshot.appearance}
        trackColor={
          snapshot.trackRows.find(({ editTarget }) => editTarget)?.color ?? null
        }
        defaultMouse={settings.defaultMouse}
        defaultClickLengths={settings.defaultClickLengths}
        gestureActive={snapshot.gestureActive}
        barNavigationFromPlaybackHead={
          snapshot.editor.session.barNavigationFromPlaybackHead
        }
        seekPlaybackOnHeadMove={snapshot.editor.session.seekPlaybackOnHeadMove}
        playFromInsertedNotes={snapshot.editor.session.playFromInsertedNotes}
        defaultPlaybackNavigation={settings.defaultPlaybackNavigation}
        onIntent={onIntent}
        onClose={onOperationSettingsClose}
      />
      <SoundDialog
        open={soundDialogOpen}
        sound={snapshot.sound}
        soundFont={snapshot.soundFont}
        soundDestination={snapshot.soundDestination}
        midiInput={snapshot.midiInput}
        midiOutput={snapshot.midiOutput}
        defaultSound={settings.defaultSound}
        onIntent={onIntent}
        onClose={onSoundClose}
      />
      <div className="editor-workspace">
        {columns.trackPanel !== 'hidden' && (
          <TrackPanel
            rows={snapshot.trackRows}
            trackDrag={snapshot.trackDrag}
            renamingTrackId={snapshot.renamingTrackId}
            minimized={columns.trackPanel === 'minimized'}
            soundDestination={snapshot.soundDestination}
            width={snapshot.layoutPreferences.trackPanelWidthPx}
            headerHeightPx={settings.viewConfig.rulerBarRowHeightPx}
            minWidth={settings.viewConfig.trackPanelMinWidthPx}
            minimizedWidth={settings.viewConfig.minimizedAreaSizePx}
            widthSplitter={({ width, height }) =>
              columns.trackPanel === 'shown'
                ? splitter('trackPanelWidthPx', width, {
                    position: width,
                    start: 0,
                    length: height,
                  })
                : null
            }
            colorPickerRanges={settings.appearanceUiRanges}
            pasteToSourceTrack={snapshot.editor.session.pasteToSourceTrack}
            getPointerKeys={getPointerKeys}
            onPointerInputUsed={discardDeferredShortcuts}
            onIntent={onIntent}
          />
        )}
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
            noteSelectionCount={snapshot.editor.session.selection.length}
            timelinePointSelectionCount={
              snapshot.editor.session.timelineSelection.length
            }
            canPaste={snapshot.canPaste}
          />
          {snapshot.timelineEditor !== null &&
            snapshot.scene.ruler.editorTarget !== null && (
              <TimelinePointDialog
                key={`${snapshot.timelineEditor.value.lane}:${snapshot.timelineEditor.at}`}
                timelineEditor={snapshot.timelineEditor}
                editorTarget={snapshot.scene.ruler.editorTarget}
                snapshot={snapshot}
                meterDenominators={settings.meterDenominators}
                onIntent={onIntent}
              />
            )}
          <AreaHeaders
            layout={areas}
            tonnetz={columns.tonnetz}
            keyboard={columns.keyboard}
            velocity={velocityLane}
            onIntent={onIntent}
          />
          {shapeDialogOpen && (
            <TonnetzShapeDialog
              shape={snapshot.tonnetzShape}
              tonnetzDisplay={snapshot.tonnetzDisplay}
              layoutPreferences={snapshot.layoutPreferences}
              deformation={snapshot.tonnetzDeformation}
              space={snapshot.editor.project.space}
              defaultShape={settings.defaultTonnetzShape}
              defaultTonnetzDisplay={settings.defaultTonnetzDisplay}
              defaultDeformation={settings.defaultTonnetzDeformation}
              presets={settings.tonnetzShapePresets}
              controlRanges={settings.tonnetzControlRanges}
              left={areas.roll.x + 8}
              top={areas.roll.y + 8}
              maxWidth={areas.roll.width - 16}
              maxHeight={areas.roll.height - 16}
              onIntent={onIntent}
              onClose={onShapeClose}
            />
          )}
          {columns.tonnetz === 'shown' &&
            splitter('tonnetzWidthPx', areas.tonnetz.width, {
              position: areas.tonnetz.x + areas.tonnetz.width,
              start: 0,
              length: size.height,
            })}
          {columns.keyboard === 'shown' &&
            splitter('keyboardWidthPx', areas.keyboard.width, {
              position: areas.keyboard.x + areas.keyboard.width,
              start: 0,
              length: size.height,
            })}
          {velocityLane === 'shown' &&
            splitter('velocityLaneHeightPx', areas.velocity.height, {
              position: areas.velocity.y,
              start: areas.velocity.x,
              length: areas.velocity.width,
            })}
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
