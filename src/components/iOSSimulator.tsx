import React from "react";
import type { PreviewRuntime } from "../utils/swift/viewBuilder";
import SwiftPreview from "./SwiftPreview";

export interface DeviceSpec {
  name: string;
  /** Logical points, matching the real device. */
  width: number;
  height: number;
  /** Safe-area insets in points. */
  safeTop: number;
  safeBottom: number;
  scale: number;
}

export const DEVICES: DeviceSpec[] = [
  { name: "iPhone 16 Pro", width: 402, height: 874, safeTop: 62, safeBottom: 34, scale: 3 },
  { name: "iPhone 16 Pro Max", width: 440, height: 956, safeTop: 62, safeBottom: 34, scale: 3 },
  { name: "iPhone 15 Pro", width: 393, height: 852, safeTop: 59, safeBottom: 34, scale: 3 },
  { name: "iPhone 15 Pro Max", width: 430, height: 932, safeTop: 59, safeBottom: 34, scale: 3 },
  { name: "iPhone SE (3rd gen)", width: 375, height: 667, safeTop: 20, safeBottom: 0, scale: 2 },
];

export interface ISSimulatorProps {
  runtime: PreviewRuntime;
  device: DeviceSpec;
  isRunning?: boolean;
  onToggleRun?: () => void;
  /** Incremented by Run, restarting the preview with fresh state. */
  runToken?: number;
  onLog?: (message: string) => void;
  emptyMessage?: string;
}

const BEZEL_PX = 14;
const MIN_SCALE = 0.2;
const MAX_SCALE = 1;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 1.25;

/** iOS-style status bar indicators. */
const StatusIcons: React.FC<{ color: string }> = ({ color }) => (
  <div className="flex items-center gap-[5px]">
    <div className="flex items-end gap-[1.5px]" aria-hidden="true">
      {[3, 5, 7, 9].map((height) => (
        <span key={height} className="w-[3px] rounded-[1px]" style={{ height, background: color }} />
      ))}
    </div>

    <svg viewBox="0 0 16 12" aria-hidden="true" className="h-[11px] w-[15px]">
      <path
        d="M1.4 4.2a9.4 9.4 0 0 1 13.2 0M3.8 6.6a6 6 0 0 1 8.4 0M6.1 9a2.7 2.7 0 0 1 3.8 0"
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="10.6" r="0.9" fill={color} />
    </svg>

    <div className="flex items-center gap-[1px]" aria-hidden="true">
      <div className="relative h-[11px] w-[22px] rounded-[3px] border p-[1.5px]" style={{ borderColor: color }}>
        <div className="h-full w-[72%] rounded-[1.5px]" style={{ background: color }} />
      </div>
      <div className="h-[4px] w-[1.5px] rounded-r-[1px]" style={{ background: color }} />
    </div>
  </div>
);

/**
 * Device mockup with the live SwiftUI preview. The device is measured against
 * the canvas and scaled with a CSS transform so it always fits without
 * scrolling, no matter how small the window is.
 */
const ISSimulator: React.FC<ISSimulatorProps> = ({
  runtime,
  device,
  isRunning = true,
  onToggleRun,
  runToken = 0,
  onLog,
  emptyMessage,
}) => {
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = React.useState(0.72);
  const [zoomOverride, setZoomOverride] = React.useState<number | null>(null);
  const [schemeOverride, setSchemeOverride] = React.useState<"light" | "dark">("light");
  const [effectiveScheme, setEffectiveScheme] = React.useState<"light" | "dark">("light");
  const [landscape, setLandscape] = React.useState(false);

  const logicalWidth = landscape ? device.height : device.width;
  const logicalHeight = landscape ? device.width : device.height;
  const deviceWidth = logicalWidth + BEZEL_PX * 2;
  const deviceHeight = logicalHeight + BEZEL_PX * 2;
  const hasDynamicIsland = device.safeTop > 30;
  const safeTop = landscape ? 0 : device.safeTop;
  const safeBottom = hasDynamicIsland ? (landscape ? 21 : device.safeBottom) : 0;

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const update = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const availableWidth = Math.max(width - 40, 0);
      const availableHeight = Math.max(height - 96, 0);
      const fit = Math.min(
        availableWidth / deviceWidth,
        availableHeight / deviceHeight,
        MAX_SCALE,
      );
      setFitScale(Number.isFinite(fit) && fit > 0 ? Math.max(MIN_SCALE, fit) : MIN_SCALE);
    };

    update();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [deviceWidth, deviceHeight]);

  const scale = zoomOverride ?? fitScale;
  const zoom = Math.round(scale * 100);
  const statusColor = effectiveScheme === "dark" ? "#FFFFFF" : "#000000";
  const screenRadius = hasDynamicIsland ? "rounded-[42px]" : "rounded-[6px]";
  const bezelRadius = hasDynamicIsland ? "rounded-[54px]" : "rounded-[24px]";

  const stepZoom = (delta: number) => {
    setZoomOverride((prev) => {
      const next = Math.round(((prev ?? fitScale) + delta) * 100) / 100;
      return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    });
  };

  const handleColorSchemeChange = React.useCallback((next: "light" | "dark") => {
    setEffectiveScheme((prev) => (prev === next ? prev : next));
  }, []);

  const canZoomOut = scale > MIN_ZOOM + 0.001;
  const canZoomIn = scale < MAX_ZOOM - 0.001;
  const statusBarHeight = hasDynamicIsland ? 54 : (device.safeTop || 20);
  const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

  return (
    <div
      ref={canvasRef}
      className="relative h-full w-full select-none overflow-hidden"
    >
      {/* Scrollable viewport: m-auto centers in fit mode while keeping top/left reachable when zoomed past the canvas. */}
      <div className="flex h-full w-full overflow-auto px-5 pb-14 pt-5">
        <div className="m-auto flex shrink-0 flex-col items-center gap-2">
        {/* Box that occupies the scaled size, keeping flex centering exact. */}
        <div
          className="relative shrink-0 transition-[width,height] duration-150"
          style={{ width: deviceWidth * scale, height: deviceHeight * scale }}
        >
          <div
            className="absolute left-1/2 top-1/2 origin-center transition-transform duration-150"
            style={{
              width: deviceWidth,
              height: deviceHeight,
              transform: `translate(-50%, -50%) scale(${scale})`,
            }}
          >
            {/* Side buttons (portrait only) */}
            {!landscape && (
              <>
                <span className="absolute -left-[2px] top-[128px] h-[24px] w-[3px] rounded-l-[2px] bg-[#2a2a2e] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" />
                <span className="absolute -left-[2px] top-[184px] h-[48px] w-[3px] rounded-l-[2px] bg-[#2a2a2e] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" />
                <span className="absolute -left-[2px] top-[242px] h-[48px] w-[3px] rounded-l-[2px] bg-[#2a2a2e] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" />
                <span className="absolute -right-[2px] top-[206px] h-[62px] w-[3px] rounded-r-[2px] bg-[#2a2a2e] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" />
              </>
            )}

            {/* Titanium bezel */}
            <div
              className={`absolute inset-0 ${bezelRadius} p-[14px] shadow-[0_36px_80px_-18px_rgba(0,0,0,0.6),0_12px_28px_rgba(0,0,0,0.35)] ring-1 ring-white/15`}
              style={{
                background:
                  "linear-gradient(145deg, #5d5d63 0%, #1c1c20 18%, #08080a 55%, #2a2a2f 100%)",
              }}
            >
              {/* Screen */}
              <div
                className={`relative h-full w-full overflow-hidden ${screenRadius} ring-1 ring-black/70 ${
                  effectiveScheme === "dark" ? "bg-black" : "bg-white"
                }`}
              >
                {/* SwiftUI preview output — fills the whole screen; the
                    preview honours the safe areas itself. */}
                <div className="absolute inset-0 select-text">
                  <SwiftPreview
                    key={`${device.name}:${runToken}`}
                    runtime={runtime}
                    onLog={onLog}
                    isRunning={isRunning}
                    safeTop={safeTop}
                    safeBottom={safeBottom}
                    colorScheme={schemeOverride}
                    onColorSchemeChange={handleColorSchemeChange}
                    emptyMessage={emptyMessage}
                  />
                </div>

                {/* iOS status bar */}
                {!landscape && (
                  <div
                    className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between font-semibold tracking-[-0.01em] ${
                      hasDynamicIsland ? "px-7 text-[12px]" : "px-3 text-[11px]"
                    }`}
                    style={{ height: statusBarHeight, color: statusColor }}
                  >
                    <span>9:41</span>
                    <StatusIcons color={statusColor} />
                  </div>
                )}

                {/* Home indicator (devices with a home button do not have one) */}
                {hasDynamicIsland && (
                  <div
                    className={`pointer-events-none absolute bottom-[7px] left-1/2 z-30 h-[5px] -translate-x-1/2 rounded-full ${
                      landscape ? "w-[209px]" : "w-[134px]"
                    } ${effectiveScheme === "dark" ? "bg-white/85" : "bg-black/85"}`}
                  />
                )}

                {/* Dynamic Island */}
                {hasDynamicIsland && !landscape && (
                  <div className="pointer-events-none absolute left-1/2 top-[11px] z-40 h-[34px] w-[118px] -translate-x-1/2 rounded-full bg-black shadow-[inset_0_1px_2px_rgba(255,255,255,0.06)]">
                    <div className="absolute right-[11px] top-1/2 h-[8px] w-[8px] -translate-y-1/2 rounded-full bg-[#111114] ring-1 ring-white/[0.07]" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[10.5px] leading-none text-[#5c5d62]">
          <span
            title={isRunning ? "Live preview" : "Preview paused"}
            className={`h-1.5 w-1.5 rounded-full ${
              isRunning ? "bg-[#30a14e]" : "bg-[#d09a1f]"
            }`}
          />
          <span className="font-medium">{device.name}</span>
          <span className="text-[#8a8b90]">iOS 18.2 · {effectiveScheme === "dark" ? "Dark" : "Light"} · {zoom}%</span>
        </div>
      </div>
      </div>

      {/* Xcode-style Canvas bottom bar */}
      <div
        role="toolbar"
        aria-label="Canvas controls"
        className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-black/15 bg-[#2c2c30]/90 px-1.5 py-1 text-[11px] text-[#dfdfe0] shadow-[0_8px_24px_rgba(0,0,0,0.3)] backdrop-blur-md"
      >
        {onToggleRun && (
          <button
            type="button"
            title={isRunning ? "Pause preview (Ctrl+.)" : "Resume preview (Ctrl+R)"}
            aria-label={isRunning ? "Pause preview" : "Resume preview"}
            aria-pressed={isRunning}
            onClick={onToggleRun}
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${focusRing} ${
              isRunning ? "bg-[#0a84ff] text-white hover:bg-[#0071e3]" : "text-[#9a9a9e] hover:bg-white/10 hover:text-white"
            }`}
          >
            {isRunning ? (
              <svg viewBox="0 0 12 12" aria-hidden="true" className="h-3 w-3">
                <rect x="2.6" y="2.2" width="2.2" height="7.6" rx="0.6" fill="currentColor" />
                <rect x="7.2" y="2.2" width="2.2" height="7.6" rx="0.6" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 12 12" aria-hidden="true" className="h-3 w-3">
                <path d="M3 2 10 6 3 10z" fill="currentColor" />
              </svg>
            )}
          </button>
        )}

        <button
          type="button"
          title={`Switch to ${schemeOverride === "light" ? "Dark" : "Light"} Appearance`}
          aria-label="Toggle iOS appearance"
          aria-pressed={effectiveScheme === "dark"}
          onClick={() => setSchemeOverride((s) => (s === "light" ? "dark" : "light"))}
          className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${focusRing} ${
            effectiveScheme === "dark" ? "bg-white/15 text-white hover:bg-white/25" : "text-[#9a9a9e] hover:bg-white/10 hover:text-white"
          }`}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true" className="h-3.5 w-3.5">
            <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M7 2a5 5 0 0 1 0 10z" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          title={landscape ? "Rotate to Portrait" : "Rotate to Landscape"}
          aria-label="Rotate device"
          aria-pressed={landscape}
          onClick={() => setLandscape((v) => !v)}
          className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${focusRing} ${
            landscape ? "bg-white/15 text-white hover:bg-white/25" : "text-[#9a9a9e] hover:bg-white/10 hover:text-white"
          }`}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true" className="h-3.5 w-3.5">
            <rect x="4" y="2" width="6" height="10" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.1" />
            <path d="M2 8.5A5.5 5.5 0 0 1 4 3" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
          </svg>
        </button>

        <span className="mx-1 h-3.5 w-px bg-white/15" />

        <button
          type="button"
          title="Zoom Out"
          aria-label="Zoom out"
          disabled={!canZoomOut}
          onClick={() => stepZoom(-0.1)}
          className={`flex h-6 w-6 items-center justify-center rounded-full text-[#9a9a9e] transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40 ${focusRing}`}
        >
          -
        </button>
        <button
          type="button"
          title="Zoom to Fit"
          aria-label="Zoom to fit"
          onClick={() => setZoomOverride(null)}
          className={`h-6 rounded-full px-1.5 text-[10px] tabular-nums text-[#dfdfe0] transition-colors hover:bg-white/10 ${focusRing}`}
        >
          {zoom}%
        </button>
        <button
          type="button"
          title="Zoom In"
          aria-label="Zoom in"
          disabled={!canZoomIn}
          onClick={() => stepZoom(0.1)}
          className={`flex h-6 w-6 items-center justify-center rounded-full text-[#9a9a9e] transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40 ${focusRing}`}
        >
          +
        </button>
      </div>
    </div>
  );
};

export default ISSimulator;
