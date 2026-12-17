import React from "react";
import Editor, { type OnMount, type BeforeMount, type Monaco } from "@monaco-editor/react";
import { SWIFT_LANGUAGE_ID, swiftMonarchLanguage, xcodeDarkTheme } from "../utils/swiftLanguage";
import type { Diagnostic } from "../utils/swift/lexer";
import type { editor as MonacoEditor } from "monaco-editor";

const registeredMonacos = new WeakSet<Monaco>();

export interface MonacoEditorHandle {
  getInstance: () => MonacoEditor.IStandaloneCodeEditor | null;
  setValue: (value: string) => void;
  getValue: () => string;
  focus: () => void;
  revealLine: (line: number) => void;
  insertSnippet: (text: string) => void;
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
    const disposablesRef = React.useRef<{ dispose: () => void }[]>([]);
    const [editorReady, setEditorReady] = React.useState(false);
    const onChangeCbRef = React.useRef(onChange);
    onChangeCbRef.current = onChange;
    const cursorCbRef = React.useRef(onCursorChange);
    cursorCbRef.current = onCursorChange;

    const handleBeforeMount: BeforeMount = (monaco) => {
      if (registeredMonacos.has(monaco)) return;
      registeredMonacos.add(monaco);
      if (!monaco.languages.getLanguages().some((lang) => lang.id === SWIFT_LANGUAGE_ID)) {
        monaco.languages.register({ id: SWIFT_LANGUAGE_ID });
      }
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
      monaco.editor.setTheme("xcode-dark");

      const emitCursor = () => {
        const pos = editorInstance.getPosition();
        if (pos) cursorCbRef.current?.(pos.lineNumber, pos.column);
      };

      disposablesRef.current.forEach((d) => d.dispose());
      disposablesRef.current = [
        editorInstance.onDidChangeCursorPosition((event) => {
          cursorCbRef.current?.(event.position.lineNumber, event.position.column);
        }),
        editorInstance.onDidChangeModel(emitCursor),
      ];
      emitCursor();
      setEditorReady(true);
      onMount?.(editorInstance);
    };

    React.useEffect(() => {
      return () => {
        disposablesRef.current.forEach((d) => d.dispose());
        disposablesRef.current = [];
      };
    }, []);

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
    }, [diagnostics, language, path, editorReady]);

    const handleChange = React.useCallback((next: string | undefined) => {
      if (next !== undefined) onChangeCbRef.current?.(next);
    }, []);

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
      insertSnippet: (text: string) => {
        const ed = instanceRef.current;
        if (!ed) return;
        ed.focus();
        const selection = ed.getSelection();
        if (selection) {
          ed.executeEdits("snippet-library", [
            { range: selection, text, forceMoveMarkers: true },
          ]);
          ed.pushUndoStop();
        }
      },
    }));

    return (
      <Editor
        height="100%"
        path={path}
        language={language}
        value={value}
        theme="xcode-dark"
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        onChange={handleChange}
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
