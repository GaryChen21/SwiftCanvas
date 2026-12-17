import React from "react";
import { interpret } from "./utils/swift";
import { useProject } from "./hooks/useProject";
import { flattenFiles } from "./utils/projectTreeOps";
import IDEWorkspace from "./components/IDEWorkspace";

const App: React.FC = () => {
  const project = useProject();
  const activeFile = project.activeFile;
  const activeContent = activeFile?.content ?? "";
  const isSwiftFile = activeFile?.fileKind === "swift";
  const [previewSource, setPreviewSource] = React.useState(activeContent);
  const lastActiveFileRef = React.useRef(project.activeFileId);

  // Switching files refreshes the canvas immediately; typing is debounced.
  React.useEffect(() => {
    const switchedFile = lastActiveFileRef.current !== project.activeFileId;
    lastActiveFileRef.current = project.activeFileId;

    if (switchedFile) {
      setPreviewSource(activeContent);
      return;
    }

    const timer = window.setTimeout(() => setPreviewSource(activeContent), 250);
    return () => window.clearTimeout(timer);
  }, [activeContent, project.activeFileId]);

  // Collect companion Swift files so views/models/App entry points resolve across files.
  const companionSources = React.useMemo(() => {
    if (!isSwiftFile) return [];
    return flattenFiles(project.tree)
      .filter((entry) => entry.node.fileKind === "swift" && entry.node.id !== project.activeFileId)
      .map((entry) => entry.node.content ?? "");
  }, [project.tree, project.activeFileId, isSwiftFile]);

  const preview = React.useMemo(
    () => (isSwiftFile ? interpret(previewSource, companionSources) : interpret("")),
    [previewSource, companionSources, isSwiftFile],
  );

  // Keep the app subscribed when canvas-time warnings arrive.
  React.useSyncExternalStore(preview.runtime.subscribe, preview.runtime.getSnapshot);

  const emptyMessage = React.useMemo(() => {
    if (!activeFile) return "Select a SwiftUI file from the Project Navigator.";
    if (!isSwiftFile) return `${activeFile.name} is not a Swift source file.`;
    if (preview.runtime.program.entry.kind === "none") {
      return `No View struct or #Preview block found in ${activeFile.name}.`;
    }
    return undefined;
  }, [activeFile, isSwiftFile, preview]);

  // Manual flush used by Run (Ctrl+R) and Refresh Preview.
  const activeContentRef = React.useRef(activeContent);
  activeContentRef.current = activeContent;

  const flushPreview = React.useCallback(() => {
    setPreviewSource(activeContentRef.current);
  }, []);

  React.useEffect(() => {
    window.addEventListener("swiftcanvas:refresh", flushPreview);
    return () => window.removeEventListener("swiftcanvas:refresh", flushPreview);
  }, [flushPreview]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-xcode-window font-ui text-xcode-text">
      <main className="min-h-0 flex-1">
        <IDEWorkspace
          project={project}
          preview={preview}
          emptyMessage={emptyMessage}
          onFlushPreview={flushPreview}
        />
      </main>
    </div>
  );
};

export default App;
