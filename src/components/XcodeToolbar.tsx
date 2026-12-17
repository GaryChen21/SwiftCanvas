import React from "react";
import type { DeviceSpec } from "./iOSSimulator";

export interface XcodeToolbarProps {
  projectName: string;
  isRunning: boolean;
  onRun: () => void;
  onStop: () => void;
  showNavigator: boolean;
  showCanvas: boolean;
  showInspector: boolean;
  showDebug: boolean;
  onToggleNavigator: () => void;
  onToggleCanvas: () => void;
  onToggleInspector: () => void;
  onToggleDebug: () => void;
  errorCount: number;
  warningCount: number;
  onOpenIssues: () => void;
  devices: DeviceSpec[];
  device: DeviceSpec;
  onSelectDevice: (device: DeviceSpec) => void;
  onQuickOpen: () => void;
  onInsertSnippet: (code: string) => void;
  canInsertSnippet?: boolean;
}

async function getWindow() {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return getCurrentWindow();
  } catch {
    return null;
  }
}

const ToolbarToggle: React.FC<{
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, active, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active}
    onClick={onClick}
    className={`flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-xcode-accent ${
      active
        ? "bg-white/15 text-xcode-text"
        : "text-xcode-textDim hover:bg-white/10 hover:text-xcode-text"
    }`}
  >
    {children}
  </button>
);

/** Small anchored dropdown used by the destination picker. */
const Dropdown: React.FC<{
  label: React.ReactNode;
  title: string;
  children: (close: () => void) => React.ReactNode;
}> = ({ label, title, children }) => {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 items-center gap-1.5 rounded-[4px] px-2 text-[11px] text-xcode-text transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-xcode-accent"
      >
        {label}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-[34px] z-[70] min-w-[190px] rounded-md border border-white/10 bg-[#2C2C30]/97 p-1 shadow-[0_18px_44px_rgba(0,0,0,0.55)] backdrop-blur"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

const MenuEntry: React.FC<{ selected?: boolean; onClick: () => void; children: React.ReactNode }> = ({
  selected = false,
  onClick,
  children,
}) => (
  <button
    type="button"
    role="menuitemradio"
    aria-checked={selected}
    onClick={onClick}
    className="flex h-7 w-full items-center gap-2 rounded-[4px] px-2 text-left text-[11.5px] text-xcode-text transition-colors hover:bg-xcode-accent hover:text-white"
  >
    <span className="w-3 shrink-0 text-[10px]">{selected ? "✓" : ""}</span>
    <span className="truncate">{children}</span>
  </button>
);

interface SwiftUISnippet {
  name: string;
  summary: string;
  code: string;
}

const SWIFTUI_SNIPPETS: readonly SwiftUISnippet[] = [
  {
    name: "VStack",
    summary: "Vertical layout stack",
    code: 'VStack(spacing: 12) {\n    Text("Hello")\n}',
  },
  {
    name: "HStack",
    summary: "Horizontal layout stack",
    code: 'HStack(spacing: 12) {\n    Text("Left")\n    Spacer()\n    Text("Right")\n}',
  },
  {
    name: "ZStack",
    summary: "Overlapping layout stack",
    code: 'ZStack {\n    Color.blue.opacity(0.2)\n    Text("Overlay")\n}',
  },
  {
    name: "Text",
    summary: "Read-only text label",
    code: 'Text("Hello, world!")',
  },
  {
    name: "Button",
    summary: "Control with tap action",
    code: 'Button("Action") {\n    print("Tapped")\n}',
  },
  {
    name: "Image (SF Symbol)",
    summary: "System symbol graphic",
    code: 'Image(systemName: "star.fill")\n    .foregroundStyle(.yellow)',
  },
  {
    name: "TextField",
    summary: "Single-line text input",
    code: 'TextField("Placeholder", text: $text)\n    .textFieldStyle(.roundedBorder)',
  },
  {
    name: "Toggle",
    summary: "On/off switch control",
    code: 'Toggle("Enabled", isOn: $isOn)',
  },
  {
    name: "List",
    summary: "Scrollable rows of views",
    code: 'List {\n    Text("First")\n    Text("Second")\n}',
  },
  {
    name: "NavigationStack",
    summary: "Stack-based navigation",
    code: 'NavigationStack {\n    Text("Home")\n        .navigationTitle("Title")\n}',
  },
  {
    name: "ScrollView",
    summary: "Scrollable content container",
    code: 'ScrollView {\n    VStack(spacing: 12) {\n        Text("Content")\n    }\n    .padding()\n}',
  },
  {
    name: "LazyVGrid",
    summary: "Two-column vertical grid",
    code: 'LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {\n    Text("Item 1")\n    Text("Item 2")\n}',
  },
];

const SnippetLibraryButton: React.FC<{
  enabled: boolean;
  onInsert: (code: string) => void;
}> = ({ enabled, onInsert }) => {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SWIFTUI_SNIPPETS;
    return SWIFTUI_SNIPPETS.filter(
      (item) => item.name.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q),
    );
  }, [query]);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    inputRef.current?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const pick = (snippet: SwiftUISnippet) => {
    onInsert(snippet.code);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={!enabled}
        title={enabled ? "Library: insert SwiftUI snippet" : "Open a file to insert snippets"}
        aria-label="Open SwiftUI Snippet Library"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors disabled:opacity-30 focus-visible:outline focus-visible:outline-1 focus-visible:outline-xcode-accent ${
          open
            ? "bg-white/15 text-xcode-text"
            : "text-xcode-textDim hover:bg-white/10 hover:text-xcode-text"
        }`}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5">
          <path d="M8 2.8v10.4M2.8 8h10.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="SwiftUI Snippet Library"
          className="absolute right-0 top-[34px] z-[75] w-[270px] overflow-hidden rounded-lg border border-white/12 bg-[#2C2C30]/97 shadow-[0_18px_44px_rgba(0,0,0,0.6)] backdrop-blur"
        >
          <div className="border-b border-white/10 p-2">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filtered.length > 0) {
                  event.preventDefault();
                  pick(filtered[0]);
                }
              }}
              placeholder="Filter SwiftUI snippets"
              aria-label="Filter SwiftUI snippets"
              spellCheck={false}
              className="h-[24px] w-full rounded-[4px] border border-white/10 bg-black/25 px-2 text-[11.5px] text-xcode-text outline-none placeholder:text-xcode-textDim/60 focus:border-[#0a84ff]"
            />
          </div>

          <div className="xcode-scroll max-h-[300px] overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-2 py-4 text-center text-[11px] text-xcode-textDim">
                No matching snippets
              </div>
            ) : (
              filtered.map((snippet) => (
                <button
                  key={snippet.name}
                  type="button"
                  onClick={() => pick(snippet)}
                  className="group flex w-full flex-col rounded-[4px] px-2 py-1.5 text-left transition-colors hover:bg-[#2E5F9E]"
                >
                  <span className="text-[11.5px] font-medium text-xcode-text group-hover:text-white">
                    {snippet.name}
                  </span>
                  <span className="text-[10px] text-xcode-textDim group-hover:text-white/75">
                    {snippet.summary}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Unified Xcode-style window toolbar: macOS traffic lights (frameless Tauri
 * drag region), navigator toggle, run/stop, scheme/destination picker,
 * centered Activity Viewer, and pane toggles.
 */
const XcodeToolbar: React.FC<XcodeToolbarProps> = ({
  projectName,
  isRunning,
  onRun,
  onStop,
  showNavigator,
  showCanvas,
  showInspector,
  showDebug,
  onToggleNavigator,
  onToggleCanvas,
  onToggleInspector,
  onToggleDebug,
  errorCount,
  warningCount,
  onOpenIssues,
  devices,
  device,
  onSelectDevice,
  onQuickOpen,
  onInsertSnippet,
  canInsertSnippet = true,
}) => {
  const minimize = async () => (await getWindow())?.minimize();
  const toggleMaximize = async () => (await getWindow())?.toggleMaximize();
  const close = async () => (await getWindow())?.close();
  const totalIssues = errorCount + warningCount;

  return (
    <header
      data-tauri-drag-region
      className="relative flex h-[42px] shrink-0 select-none items-center gap-1.5 border-b border-black/60 bg-xcode-toolbar px-3"
    >
      {/* macOS-style traffic lights */}
      <div className="no-drag mr-1.5 flex items-center gap-2">
        <button
          type="button"
          onClick={close}
          title="Close"
          aria-label="Close window"
          className="h-3 w-3 rounded-full bg-[#ff5f57] transition-opacity hover:opacity-80"
        />
        <button
          type="button"
          onClick={minimize}
          title="Minimize"
          aria-label="Minimize window"
          className="h-3 w-3 rounded-full bg-[#febc2e] transition-opacity hover:opacity-80"
        />
        <button
          type="button"
          onClick={toggleMaximize}
          title="Zoom"
          aria-label="Maximize window"
          className="h-3 w-3 rounded-full bg-[#28c840] transition-opacity hover:opacity-80"
        />
      </div>

      {/* Left sidebar toggle (Xcode places this right beside traffic lights) */}
      <div className="no-drag flex items-center gap-1">
        <ToolbarToggle
          label="Hide or show the Navigator (Ctrl+0)"
          active={showNavigator}
          onClick={onToggleNavigator}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
            <rect x="1.5" y="2" width="13" height="12" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1" />
            <path d="M5.6 2v12" stroke="currentColor" strokeWidth="1" />
            <path d="M3 4.6h1.4M3 6.6h1.4M3 8.6h1.4" stroke="currentColor" strokeWidth="0.8" strokeLinecap="round" />
          </svg>
        </ToolbarToggle>

        {/* Stop / Run */}
        <button
          type="button"
          title="Stop (Ctrl+.)"
          aria-label="Stop"
          onClick={onStop}
          disabled={!isRunning}
          className="flex h-7 w-7 items-center justify-center rounded-[5px] text-xcode-textDim transition-colors hover:bg-white/10 hover:text-xcode-text disabled:opacity-30 focus-visible:outline focus-visible:outline-1 focus-visible:outline-xcode-accent"
        >
          <svg viewBox="0 0 14 14" aria-hidden="true" className="h-3 w-3">
            <rect x="3" y="3" width="8" height="8" rx="1.2" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          title="Build and then run the current scheme (Ctrl+R)"
          aria-label="Run"
          onClick={onRun}
          className={`flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-xcode-accent ${
            isRunning ? "text-[#30d158] hover:bg-white/10" : "text-xcode-textDim hover:bg-white/10 hover:text-xcode-text"
          }`}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true" className="h-3.5 w-3.5">
            <path d="M3.4 2.2 11.5 7l-8.1 4.8z" fill="currentColor" />
          </svg>
        </button>

        {/* Combined Scheme > Destination control */}
        <div className="ml-1 flex items-center gap-1 rounded-[5px] border border-white/10 bg-black/15 pl-2 pr-0.5">
          <div className="flex h-7 items-center gap-1.5 text-[11px] text-xcode-text">
            <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5 text-[#f05138]">
              <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" />
              <path
                d="M11.4 8.2c-.35-.55-1-.9-1.75-.9-1.05 0-1.8.55-1.8 1.2 0 .55.45.85 1.4 1.05.95.2 1.5.5 1.5 1.15 0 .75-.75 1.25-1.8 1.25-.85 0-1.6-.3-2-.85"
                fill="none"
                stroke="#fff"
                strokeWidth="0.95"
                strokeLinecap="round"
              />
            </svg>
            <span className="max-w-[100px] truncate font-medium">{projectName}</span>
          </div>
          <span className="text-[10px] text-xcode-textDim/50">&rsaquo;</span>
          <Dropdown
            title="Select a destination"
            label={
              <>
                <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5 text-xcode-textDim">
                  <rect x="4" y="1.2" width="8" height="13.6" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1" />
                  <path d="M7 3.4h2" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                </svg>
                <span className="max-w-[120px] truncate">{device.name}</span>
              </>
            }
          >
            {(closeMenu) => (
              <>
                <div className="px-2 pb-1 pt-0.5 text-[10px] uppercase tracking-[0.06em] text-xcode-textDim/80">
                  iOS Simulators
                </div>
                {devices.map((entry) => (
                  <MenuEntry
                    key={entry.name}
                    selected={entry.name === device.name}
                    onClick={() => {
                      onSelectDevice(entry);
                      closeMenu();
                    }}
                  >
                    {entry.name} ({entry.width}×{entry.height})
                  </MenuEntry>
                ))}
              </>
            )}
          </Dropdown>
        </div>
      </div>

      {/* Centered Xcode Activity Viewer */}
      <div className="no-drag pointer-events-auto mx-auto hidden h-[26px] min-w-[180px] max-w-[420px] flex-1 items-center justify-between gap-3 rounded-[6px] border border-white/10 bg-black/25 px-3 text-[11px] text-xcode-text shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] md:flex">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              errorCount > 0
                ? "bg-[#ff453a]"
                : warningCount > 0
                  ? "bg-[#ffd60a]"
                  : isRunning
                    ? "bg-[#30d158]"
                    : "bg-[#8e8e93]"
            }`}
          />
          <span className="truncate font-medium text-xcode-text/90">
            {projectName}
          </span>
          <span className="truncate text-xcode-textDim">
            {errorCount > 0
              ? `Build issues (${errorCount})`
              : isRunning
                ? "Running"
                : "Paused"}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenIssues}
          title={totalIssues === 0 ? "No issues" : "Show Issues in Debug Area"}
          className="flex shrink-0 items-center gap-2 rounded px-1 py-0.5 text-[10.5px] tabular-nums transition-colors hover:bg-white/10"
        >
          {errorCount > 0 && (
            <span className="flex items-center gap-1 text-[#ff6961]">
              <span className="inline-block h-2 w-2 rounded-full bg-[#ff453a]" />
              {errorCount}
            </span>
          )}
          {warningCount > 0 && (
            <span className="flex items-center gap-1 text-[#ffd60a]">
              <span className="inline-block h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-[#ffd60a]" />
              {warningCount}
            </span>
          )}
          {totalIssues === 0 && (
            <span className="text-[10px] text-xcode-textDim/70">Ready</span>
          )}
        </button>
      </div>

      {/* Right utility toggles */}
      <div className="no-drag ml-auto flex items-center gap-1 md:ml-0">
        <SnippetLibraryButton enabled={canInsertSnippet} onInsert={onInsertSnippet} />

        <ToolbarToggle
          label="Open Quickly (Ctrl+Shift+O / Ctrl+P)"
          active={false}
          onClick={onQuickOpen}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5">
            <circle cx="6.8" cy="6.8" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="m10.4 10.4 3.4 3.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </ToolbarToggle>

        <ToolbarToggle
          label="Toggle Preview Canvas"
          active={showCanvas}
          onClick={onToggleCanvas}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
            <rect x="3.4" y="1.4" width="9.2" height="13.2" rx="2.1" fill="none" stroke="currentColor" strokeWidth="1.1" />
            <path d="M6.6 3.2h2.8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
        </ToolbarToggle>

        <ToolbarToggle
          label="Hide or show the Debug area (Ctrl+Shift+Y)"
          active={showDebug}
          onClick={onToggleDebug}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
            <rect x="1.5" y="2" width="13" height="12" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1" />
            <path d="M1.5 10.2h13" stroke="currentColor" strokeWidth="1" />
            <path d="m4.4 5.4 1.4 1.4-1.4 1.4M7.6 8.2h3.2" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </ToolbarToggle>

        <ToolbarToggle
          label="Hide or show the Inspectors (Ctrl+Alt+0)"
          active={showInspector}
          onClick={onToggleInspector}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
            <rect x="1.5" y="2" width="13" height="12" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1" />
            <path d="M10.4 2v12" stroke="currentColor" strokeWidth="1" />
            <path d="M11.9 5h1.2M11.9 7h1.2M11.9 9h1.2" stroke="currentColor" strokeWidth="0.8" strokeLinecap="round" />
          </svg>
        </ToolbarToggle>
      </div>
    </header>
  );
};

export default XcodeToolbar;
