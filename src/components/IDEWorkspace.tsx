import React from "react";
import type { InterpretResult } from "../utils/swift";
import { SWIFT_LANGUAGE_ID } from "../utils/swiftLanguage";
import type { ProjectState } from "../hooks/useProject";
import { findNode } from "../utils/projectTreeOps";
import CodeEditor, { type MonacoEditorHandle } from "./CodeEditor";
import ISSimulator, { DEVICES, type DeviceSpec } from "./iOSSimulator";
import ProjectNavigator from "./ProjectNavigator";
import InspectorPanel from "./InspectorPanel";
import XcodeToolbar from "./XcodeToolbar";
import QuickOpen from "./QuickOpen";
import { DeviceIcon, FileTypeIcon, GenericFileIcon } from "./FileIcons";

export interface IDEWorkspaceProps {
  project: ProjectState;
  preview: InterpretResult;
  emptyMessage?: string;
  onFlushPreview: () => void;
}

type DebugTab = "console" | "issues";

function languageForFileKind(kind?: string): string {
  if (kind === "swift") return SWIFT_LANGUAGE_ID;
  if (kind === "json") return "json";
  if (kind === "plist") return "xml";
  return "plaintext";
}

/**
 * Xcode workspace shell: unified window toolbar, navigator (Project/Find/Issues),
 * tabbed source editor with Jump Bar, live SwiftUI canvas, inspector, and
 * toggleable debug area — all with drag-resizable splitters.
 */
const IDEWorkspace: React.FC<IDEWorkspaceProps> = ({
  project,
  preview,
  emptyMessage,
  onFlushPreview,
}) => {
  const editorRef = React.useRef<MonacoEditorHandle>(null);
  const activeFile = project.activeFile;
  const activeContent = activeFile?.content ?? "";
  const editorLanguage = languageForFileKind(activeFile?.fileKind);

  const [isRunning, setIsRunning] = React.useState(true);
  const [runToken, setRunToken] = React.useState(0);
  const [showNavigator, setShowNavigator] = React.useState(true);
  const [showCanvas, setShowCanvas] = React.useState(true);
  const [showInspector, setShowInspector] = React.useState(false);
  const [showDebug, setShowDebug] = React.useState(false);
  const [debugTab, setDebugTab] = React.useState<DebugTab>("console");
  const [logs, setLogs] = React.useState<string[]>([]);
  const [device, setDevice] = React.useState<DeviceSpec>(DEVICES[0]);
  const [quickOpen, setQuickOpen] = React.useState(false);
  const [cursor, setCursor] = React.useState<{ line: number; column: number }>({ line: 1, column: 1 });

  // Resizable pane dimensions (in px).
  const workspaceRef = React.useRef<HTMLDivElement>(null);
  const [workspaceWidth, setWorkspaceWidth] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const [navWidth, setNavWidth] = React.useState(248);
  const [canvasWidth, setCanvasWidth] = React.useState(440);
  const [debugHeight, setDebugHeight] = React.useState(148);

  React.useEffect(() => {
    const el = workspaceRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) setWorkspaceWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Clamp side panes on narrow windows (e.g. 1080x680) so the editor stays usable.
  const MIN_EDITOR_WIDTH = 280;
  const MIN_NAV_WIDTH = 180;
  const MIN_CANVAS_WIDTH = 260;
  const INSPECTOR_WIDTH = 250;
  const splitterTotal = (showNavigator ? 3 : 0) + (showCanvas ? 3 : 0);
  const inspectorTotal = showInspector ? INSPECTOR_WIDTH : 0;

  let effectiveNavWidth = showNavigator ? navWidth : 0;
  let effectiveCanvasWidth = showCanvas ? canvasWidth : 0;
  const deficit =
    effectiveNavWidth + effectiveCanvasWidth + inspectorTotal + splitterTotal + MIN_EDITOR_WIDTH - workspaceWidth;
  if (deficit > 0) {
    let remaining = deficit;
    if (showCanvas) {
      const shrinkCanvas = Math.min(remaining, Math.max(0, effectiveCanvasWidth - MIN_CANVAS_WIDTH));
      effectiveCanvasWidth -= shrinkCanvas;
      remaining -= shrinkCanvas;
    }
    if (showNavigator && remaining > 0) {
      const shrinkNav = Math.min(remaining, Math.max(0, effectiveNavWidth - MIN_NAV_WIDTH));
      effectiveNavWidth -= shrinkNav;
    }
  }

  const maxNavDrag = Math.max(
    MIN_NAV_WIDTH,
    Math.min(420, workspaceWidth - effectiveCanvasWidth - inspectorTotal - splitterTotal - MIN_EDITOR_WIDTH),
  );
  const maxCanvasDrag = Math.max(
    MIN_CANVAS_WIDTH,
    Math.min(760, workspaceWidth - effectiveNavWidth - inspectorTotal - splitterTotal - MIN_EDITOR_WIDTH),
  );

  const startHorizontalDrag = (
    event: React.MouseEvent,
    initial: number,
    min: number,
    max: number,
    sign: 1 | -1,
    apply: (next: number) => void,
  ) => {
    event.preventDefault();
    const startX = event.clientX;
    const onMove = (moveEvent: MouseEvent) => {
      const delta = (moveEvent.clientX - startX) * sign;
      apply(Math.min(max, Math.max(min, initial + delta)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startVerticalDrag = (
    event: React.MouseEvent,
    initial: number,
    min: number,
    max: number,
    apply: (next: number) => void,
  ) => {
    event.preventDefault();
    const startY = event.clientY;
    const onMove = (moveEvent: MouseEvent) => {
      const delta = startY - moveEvent.clientY;
      apply(Math.min(max, Math.max(min, initial + delta)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "row-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  React.useSyncExternalStore(preview.runtime.subscribe, preview.runtime.getSnapshot);
  const diagnostics = preview.runtime.diagnostics;
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter((d) => d.severity === "warn").length;

  const selectedNode = React.useMemo(
    () => findNode(project.tree, project.selectedNodeId) ?? activeFile,
    [project.tree, project.selectedNodeId, activeFile],
  );

  const openTabs = React.useMemo(
    () =>
      project.openTabIds
        .map((id) => findNode(project.tree, id))
        .filter((node): node is NonNullable<typeof node> => node !== null && node.kind === "file"),
    [project.openTabIds, project.tree],
  );

  const handleLog = React.useCallback((message: string) => {
    setLogs((previous) => [...previous.slice(-199), message]);
  }, []);

  const handleRun = React.useCallback(() => {
    onFlushPreview();
    preview.runtime.restart();
    setIsRunning(true);
    setRunToken((token) => token + 1);
    setLogs([`Run ${project.tree.name} on ${device.name}...`]);
  }, [onFlushPreview, preview, project.tree.name, device.name]);

  const handleStop = React.useCallback(() => {
    setIsRunning(false);
    setLogs((previous) => [...previous, "Preview paused."]);
  }, []);

  const handleOpenIssues = React.useCallback(() => {
    setShowDebug(true);
    setDebugTab("issues");
  }, []);

  const handleRevealLine = React.useCallback((line: number) => {
    editorRef.current?.revealLine(line);
  }, []);

  const handleInsertSnippet = React.useCallback((code: string) => {
    editorRef.current?.insertSnippet(code);
  }, []);

  // Xcode-style keyboard shortcuts.
  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();

      if (key === "r" && !event.shiftKey) {
        event.preventDefault();
        handleRun();
        return;
      }
      if (event.key === ".") {
        event.preventDefault();
        handleStop();
        return;
      }
      if (key === "p" || (key === "o" && event.shiftKey)) {
        event.preventDefault();
        setQuickOpen(true);
        return;
      }
      if (key === "0" && event.altKey) {
        event.preventDefault();
        setShowInspector((value) => !value);
        return;
      }
      if (key === "0") {
        event.preventDefault();
        setShowNavigator((value) => !value);
        return;
      }
      if (key === "k" && event.shiftKey) {
        event.preventDefault();
        setShowDebug(true);
        setDebugTab("console");
        setLogs([]);
        return;
      }
      if ((key === "y" || key === "l") && event.shiftKey) {
        event.preventDefault();
        setShowDebug((value) => !value);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleRun, handleStop]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-xcode-window">
      <XcodeToolbar
        projectName={project.tree.name}
        isRunning={isRunning}
        onRun={handleRun}
        onStop={handleStop}
        showNavigator={showNavigator}
        showCanvas={showCanvas}
        showInspector={showInspector}
        showDebug={showDebug}
        onToggleNavigator={() => setShowNavigator((value) => !value)}
        onToggleCanvas={() => setShowCanvas((value) => !value)}
        onToggleInspector={() => setShowInspector((value) => !value)}
        onToggleDebug={() => setShowDebug((value) => !value)}
        errorCount={errorCount}
        warningCount={warningCount}
        onOpenIssues={handleOpenIssues}
        devices={DEVICES}
        device={device}
        onSelectDevice={setDevice}
        onQuickOpen={() => setQuickOpen(true)}
        onInsertSnippet={handleInsertSnippet}
        canInsertSnippet={Boolean(activeFile)}
      />

      <div ref={workspaceRef} className="flex min-h-0 flex-1 overflow-hidden">
        {showNavigator && (
          <>
            <ProjectNavigator
              project={project}
              width={effectiveNavWidth}
              diagnostics={diagnostics}
              onRevealLine={handleRevealLine}
            />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize navigator"
              onMouseDown={(e) => startHorizontalDrag(e, effectiveNavWidth, MIN_NAV_WIDTH, maxNavDrag, 1, setNavWidth)}
              className="w-[3px] shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#0a84ff]/70"
            />
          </>
        )}

        {/* Source editor */}
        <section className="flex h-full min-h-0 min-w-[260px] flex-1 basis-0 flex-col bg-xcode-editor">
          {/* Xcode multi-file tab bar */}
          <div className="flex h-[30px] shrink-0 items-center overflow-x-auto border-b border-black/50 bg-[#252529]">
            {openTabs.map((tab) => {
              const isActive = tab.id === activeFile?.id;
              return (
                <div
                  key={tab.id}
                  className={`group flex h-full max-w-[200px] shrink-0 items-center gap-1.5 border-r border-black/40 px-2.5 text-[11px] transition-colors ${
                    isActive
                      ? "bg-xcode-editor text-xcode-text"
                      : "bg-[#2a2a2e] text-xcode-textDim hover:bg-[#323236] hover:text-xcode-text"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => project.selectNode(tab)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <FileTypeIcon kind={tab.fileKind} name={tab.name} />
                    <span className="truncate whitespace-nowrap">{tab.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${tab.name}`}
                    title={`Close ${tab.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      project.closeTab(tab.id);
                    }}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[11px] leading-none transition-opacity hover:bg-white/15 hover:text-white ${
                      isActive ? "opacity-70" : "opacity-0 group-hover:opacity-70"
                    }`}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>

          {/* Xcode Jump Bar */}
          <div className="flex h-[26px] shrink-0 items-center justify-between gap-2 border-b border-black/40 bg-[#242428] px-3 text-[11px]">
            <div className="flex min-w-0 items-center gap-1 text-xcode-textDim">
              {project.activeFilePath.length > 0 ? (
                project.activeFilePath.map((node, index) => {
                  const isLast = index === project.activeFilePath.length - 1;
                  return (
                    <React.Fragment key={node.id}>
                      {index > 0 && <span className="text-xcode-textDim/40">&rsaquo;</span>}
                      <span
                        className={`truncate ${
                          isLast ? "font-medium text-xcode-text" : "text-xcode-textDim"
                        }`}
                      >
                        {node.name}
                      </span>
                    </React.Fragment>
                  );
                })
              ) : (
                <span>No Selection</span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {activeFile && (
                <span className="text-[10px] tabular-nums text-xcode-textDim/75">
                  Ln {cursor.line}, Col {cursor.column}
                </span>
              )}
              <button
                type="button"
                onClick={onFlushPreview}
                title="Refresh Preview"
                aria-label="Refresh Preview"
                className="flex h-5 w-5 items-center justify-center rounded text-[12px] text-xcode-textDim transition-colors hover:bg-white/10 hover:text-xcode-text"
              >
                &#8635;
              </button>
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden select-text">
            {activeFile ? (
              <CodeEditor
                ref={editorRef}
                path={`file:///${activeFile.id}`}
                value={activeContent}
                language={editorLanguage}
                diagnostics={activeFile.fileKind === "swift" ? diagnostics : []}
                onChange={(next) => project.updateFileContent(activeFile.id, next)}
                onCursorChange={(line, column) => setCursor({ line, column })}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-xcode-editor text-xcode-textDim">
                <GenericFileIcon />
                <p className="text-[12px] font-medium text-xcode-text">No Editor</p>
                <p className="text-[11px]">
                  Select a file in the Project Navigator or press Ctrl+Shift+O.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Preview canvas */}
        {showCanvas && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize preview canvas"
              onMouseDown={(e) => startHorizontalDrag(e, effectiveCanvasWidth, MIN_CANVAS_WIDTH, maxCanvasDrag, -1, setCanvasWidth)}
              className="w-[3px] shrink-0 cursor-col-resize bg-black/50 transition-colors hover:bg-[#0a84ff]/70"
            />
            <section
              className="flex h-full min-h-0 shrink-0 flex-col"
              style={{ width: effectiveCanvasWidth }}
            >
              <div className="flex h-[28px] shrink-0 items-center justify-between gap-2 border-b border-black/40 bg-[#2a2a2e] px-3">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                  <span className="text-xcode-textDim">
                    <DeviceIcon />
                  </span>
                  <span className="text-xcode-textDim">Canvas</span>
                  <span className="text-xcode-textDim/40">&rsaquo;</span>
                  <span className="truncate font-medium text-xcode-text">{device.name}</span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-medium text-xcode-textDim">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      !isRunning
                        ? "bg-[#8e8e93]"
                        : errorCount > 0
                          ? "bg-[#ff453a]"
                          : warningCount > 0
                            ? "bg-[#ffd60a]"
                            : "bg-[#30d158]"
                    }`}
                  />
                  <span>
                    {!isRunning ? "Paused" : errorCount > 0 ? "Errors" : warningCount > 0 ? "Warnings" : "Live"}
                  </span>
                </div>
              </div>

              <div
                className="relative min-h-0 flex-1 overflow-hidden"
                style={{
                  background:
                    "radial-gradient(ellipse at 50% 34%, #f5f5f7 0%, #dedee2 48%, #c9cace 100%)",
                }}
              >
                <ISSimulator
                  runtime={preview.runtime}
                  device={device}
                  isRunning={isRunning}
                  onToggleRun={() => (isRunning ? handleStop() : handleRun())}
                  runToken={runToken}
                  onLog={handleLog}
                  emptyMessage={emptyMessage}
                />
              </div>
            </section>
          </>
        )}

        {showInspector && (
          <InspectorPanel
            node={selectedNode}
            tree={project.tree}
            preview={preview}
            onClose={() => setShowInspector(false)}
          />
        )}
      </div>

      {/* Debug area */}
      {showDebug && (
        <>
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize debug area"
            onMouseDown={(e) => startVerticalDrag(e, debugHeight, 90, 420, setDebugHeight)}
            className="h-[3px] shrink-0 cursor-row-resize bg-black/50 transition-colors hover:bg-[#0a84ff]/70"
          />
          <div
            className="flex shrink-0 flex-col bg-[#1b1b1f]"
            style={{ height: debugHeight }}
          >
            <div className="flex h-[26px] shrink-0 items-center justify-between border-b border-black/40 bg-xcode-chromeAlt px-2">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setDebugTab("console")}
                  className={`flex h-[22px] items-center gap-1.5 rounded-[4px] px-2 text-[10px] transition-colors ${
                    debugTab === "console"
                      ? "bg-white/10 text-xcode-text"
                      : "text-xcode-textDim hover:text-xcode-text"
                  }`}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3">
                    <rect x="1.5" y="2" width="13" height="12" rx="1.7" fill="none" stroke="currentColor" strokeWidth="1" />
                    <path d="m4.2 5.6 2.2 2-2.2 2M8 9.6h3.4" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Console
                </button>
                <button
                  type="button"
                  onClick={() => setDebugTab("issues")}
                  className={`flex h-[22px] items-center gap-1.5 rounded-[4px] px-2 text-[10px] transition-colors ${
                    debugTab === "issues"
                      ? "bg-white/10 text-xcode-text"
                      : "text-xcode-textDim hover:text-xcode-text"
                  }`}
                >
                  Issues
                  <span className="rounded-full bg-black/30 px-1 text-[9px] tabular-nums">
                    {diagnostics.length}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1">
                <span className="mr-2 text-[9.5px] text-xcode-textDim/70">
                  {logs.length === 1 ? "1 log line" : `${logs.length} log lines`}
                </span>
                <button
                  type="button"
                  title="Clear Console (Ctrl+Shift+K)"
                  aria-label="Clear Console"
                  onClick={() => setLogs([])}
                  className="flex h-5 w-5 items-center justify-center rounded text-xcode-textDim hover:bg-white/10 hover:text-xcode-text"
                >
                  <svg viewBox="0 0 14 14" aria-hidden="true" className="h-3 w-3">
                    <path d="M3 4.2h8M5.2 4.2V3h3.6v1.2M4.2 4.2l.5 7.3h4.6l.5-7.3" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  title="Hide Debug Area (Ctrl+Shift+Y)"
                  aria-label="Hide Debug Area"
                  onClick={() => setShowDebug(false)}
                  className="flex h-5 w-5 items-center justify-center rounded text-xcode-textDim hover:bg-white/10 hover:text-xcode-text"
                >
                  <svg viewBox="0 0 10 10" aria-hidden="true" className="h-2.5 w-2.5">
                    <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="xcode-scroll min-h-0 flex-1 overflow-auto px-3 py-1.5 font-mono text-[10.5px] leading-5 text-xcode-text/85">
              {debugTab === "console" ? (
                logs.length > 0 ? (
                  logs.map((line, index) => (
                    <div key={`${index}-${line}`} className="whitespace-pre-wrap">
                      <span className="mr-2 select-none text-xcode-textDim/50">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      {line}
                    </div>
                  ))
                ) : (
                  <div className="text-xcode-textDim/60">
                    No console output. Use print() or a Button action in the preview.
                  </div>
                )
              ) : diagnostics.length > 0 ? (
                diagnostics.map((diagnostic, index) => (
                  <button
                    key={`${diagnostic.start}-${index}`}
                    type="button"
                    onClick={() => handleRevealLine(diagnostic.line || 1)}
                    className="flex w-full items-baseline gap-2 rounded px-1 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <span
                      className={
                        diagnostic.severity === "error"
                          ? "text-red-400"
                          : diagnostic.severity === "warn"
                            ? "text-amber-400"
                            : "text-sky-400"
                      }
                    >
                      {diagnostic.severity.toUpperCase()}
                    </span>
                    <span className="shrink-0 text-xcode-textDim">line {diagnostic.line || 1}</span>
                    <span className="truncate">{diagnostic.message}</span>
                  </button>
                ))
              ) : (
                <div className="text-xcode-textDim/60">No issues in the current file.</div>
              )}
            </div>
          </div>
        </>
      )}

      {quickOpen && (
        <QuickOpen
          tree={project.tree}
          onSelect={(node) => project.selectNode(node)}
          onClose={() => setQuickOpen(false)}
        />
      )}
    </div>
  );
};

export default IDEWorkspace;
