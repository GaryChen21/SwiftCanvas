import React from "react";
import Editor, { type OnMount, type BeforeMount, type Monaco } from "@monaco-editor/react";
import { SWIFT_LANGUAGE_ID, swiftMonarchLanguage, xcodeDarkTheme } from "../utils/swiftLanguage";
import type { Diagnostic } from "../utils/swift/lexer";
import type { editor as MonacoEditor } from "monaco-editor";

let swiftRegistered = false;

export interface MonacoEditorHandle {
  getInstance: () => MonacoEditor.IStandaloneCodeEditor | null;
  setValue: (value: string) => void;
  getValue: () => string;
  focus: () => void;
  revealLine: (line: number) => void;
}

export interface CodeEditorProps {
  /** Stable per-file identifier so Monaco preserves undo history across tab switches. */
  path?: string;
  value: string;
  language?: string;
  readOnly?: boolean;
  minimap?: boolean;
  diagnostics?: readonly Diagnostic[];
  onChange?: (value: string) => void;
  onCursorChange?: (line: number, column: number) => void;
  onMount?: (instance: MonacoEditor.IStandaloneCodeEditor) => void;
}

const CodeEditor = React.forwardRef<MonacoEditorHandle, CodeEditorProps>(
  function CodeEditor(
    {
      path,
      value,
      language = SWIFT_LANGUAGE_ID,
      readOnly = false,
      minimap = false,
      diagnostics = [],
      onChange,
      onCursorChange,
      onMount,
    },
    ref,
  ) {
    const instanceRef = React.useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
    const monacoRef = React.useRef<Monaco | null>(null);
    const cursorCbRef = React.useRef(onCursorChange);
    cursorCbRef.current = onCursorChange;

    const handleBeforeMount: BeforeMount = (monaco) => {
      if (swiftRegistered) return;
      swiftRegistered = true;
      monaco.languages.register({ id: SWIFT_LANGUAGE_ID });
      monaco.languages.setMonarchTokensProvider(SWIFT_LANGUAGE_ID, swiftMonarchLanguage);
      monaco.languages.setLanguageConfiguration(SWIFT_LANGUAGE_ID, {
        comments: { lineComment: "//", blockComment: ["/*", "*/"] },
        brackets: [
          ["{", "}"],
          ["[", "]"],
          ["(", ")"],
        ],
        autoClosingPairs: [
          { open: "{", close: "}" },
          { open: "[", close: "]" },
          { open: "(", close: ")" },
          { open: '"', close: '"' },
        ],
        surroundingPairs: [
          { open: "{", close: "}" },
          { open: "[", close: "]" },
          { open: "(", close: ")" },
          { open: '"', close: '"' },
        ],
      });

      monaco.editor.defineTheme("xcode-dark", xcodeDarkTheme);
    };

    const handleMount: OnMount = (editorInstance, monaco) => {
      instanceRef.current = editorInstance;
      monacoRef.current = monaco;
      editorInstance.onDidChangeCursorPosition((event) => {
        cursorCbRef.current?.(event.position.lineNumber, event.position.column);
      });
      onMount?.(editorInstance);
    };

    // Sync Swift diagnostics into inline Monaco markers (squiggles + gutter).
    React.useEffect(() => {
      const monaco = monacoRef.current;
      const model = instanceRef.current?.getModel();
      if (!monaco || !model) return;

      if (language !== SWIFT_LANGUAGE_ID || diagnostics.length === 0) {
        monaco.editor.setModelMarkers(model, "swiftcanvas", []);
        return;
      }

      const maxLine = model.getLineCount();
      const markers: MonacoEditor.IMarkerData[] = diagnostics.map((d) => {
        const line = Math.min(Math.max(1, d.line || 1), maxLine);
        const lineLen = model.getLineLength(line);
        return {
          severity:
            d.severity === "error"
              ? monaco.MarkerSeverity.Error
              : d.severity === "warn"
                ? monaco.MarkerSeverity.Warning
                : monaco.MarkerSeverity.Info,
          message: d.message,
          startLineNumber: line,
          startColumn: 1,
          endLineNumber: line,
          endColumn: Math.max(2, lineLen + 1),
        };
      });
      monaco.editor.setModelMarkers(model, "swiftcanvas", markers);
    }, [diagnostics, language, path]);

    React.useImperativeHandle(ref, () => ({
      getInstance: () => instanceRef.current,
      setValue: (next) => instanceRef.current?.setValue(next),
      getValue: () => instanceRef.current?.getValue() ?? "",
      focus: () => instanceRef.current?.focus(),
      revealLine: (line: number) => {
        const ed = instanceRef.current;
        if (!ed) return;
        const clamped = Math.max(1, line);
        ed.revealLineInCenter(clamped);
        ed.setPosition({ lineNumber: clamped, column: 1 });
        ed.focus();
      },
    }));

    return (
      <Editor
        height="100%"
        path={path}
        language={language}
        defaultValue={value}
        value={value}
        theme="xcode-dark"
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        onChange={(next) => {
          if (next !== undefined) onChange?.(next);
        }}
        options={{
          readOnly,
          minimap: { enabled: minimap },
          fontFamily: "'SF Mono', Menlo, Monaco, 'Cascadia Code', Consolas, monospace",
          fontSize: 13,
          lineHeight: 20,
          tabSize: 4,
          insertSpaces: true,
          renderWhitespace: "boundary",
          bracketPairColorization: { enabled: false },
          guides: { indentation: true, bracketPairs: true },
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
          padding: { top: 8, bottom: 8 },
          smoothScrolling: true,
          cursorBlinking: "smooth",
          cursorSmoothCaretAnimation: "on",
          automaticLayout: true,
          scrollBeyondLastLine: false,
          contextmenu: true,
          lineNumbersMinChars: 4,
        }}
      />
    );
  },
);

export default CodeEditor;
