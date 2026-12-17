import React from "react";
import {
  DEFAULT_EXPANDED_FOLDERS,
  DEFAULT_SELECTED_FILE,
  PROJECT_TREE,
  type ProjectFileKind,
  type ProjectNode,
} from "../data/projectTree";
import {
  collectFolderIds,
  findNode,
  findNodePath,
  findParentId,
  firstFileId,
  insertChild,
  removeNode,
  updateFileContent as patchFileContent,
  updateNode,
} from "../utils/projectTreeOps";

export type CreateNodeKind = "file" | "folder";

export interface CreatedNode {
  id: string;
  kind: CreateNodeKind;
}

export interface ProjectState {
  tree: ProjectNode;
  expandedIds: ReadonlySet<string>;
  selectedNodeId: string;
  activeFileId: string;
  openTabIds: readonly string[];
  activeFile: ProjectNode | null;
  activeFilePath: ProjectNode[];
  toggleFolder: (id: string) => void;
  collapseAll: () => void;
  selectNode: (node: ProjectNode) => void;
  closeTab: (id: string) => void;
  addNode: (kind: CreateNodeKind, referenceId: string) => CreatedNode | null;
  renameNode: (id: string, name: string) => void;
  deleteNode: (id: string) => void;
  updateFileContent: (id: string, content: string) => void;
  resetProject: () => void;
}

const NEW_SWIFT_FILE = `import SwiftUI

struct NewView: View {
    var body: some View {
        VStack {
            Text("New SwiftUI file")
                .font(.title)
                .foregroundColor(.blue)
                .padding()
        }
    }
}
`;

let nodeIdCounter = 0;

function createNodeId(parentId: string): string {
  nodeIdCounter += 1;
  return `${parentId}/node-${Date.now().toString(36)}-${nodeIdCounter}`;
}

function uniqueChildName(
  parent: ProjectNode,
  baseName: string,
  extension = "",
): string {
  const names = new Set(
    (parent.children ?? []).map((child) => child.name.toLowerCase()),
  );

  let name = `${baseName}${extension}`;
  let index = 2;
  while (names.has(name.toLowerCase())) {
    name = `${baseName} ${index}${extension}`;
    index += 1;
  }
  return name;
}

const STORAGE_KEY = "swiftcanvas.project.v1";

function fileKindForName(name: string): ProjectFileKind {
  const lower = name.toLowerCase();
  if (lower.endsWith(".swift")) return "swift";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".plist") || lower.endsWith(".xml")) return "plist";
  if (lower.endsWith(".xcassets") || lower.endsWith(".colorset") || lower.endsWith(".appiconset")) return "asset";
  return "generic";
}

function loadSavedTree(): ProjectNode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return PROJECT_TREE;
    const parsed = JSON.parse(raw) as ProjectNode;
    if (parsed && parsed.id === "root" && parsed.kind === "folder" && Array.isArray(parsed.children)) {
      return parsed;
    }
  } catch {
    // Ignore storage read/parse errors and fall back to default template.
  }
  return PROJECT_TREE;
}

/**
 * Owns the mutable Xcode project: nested tree, folder expansion, selection,
 * open editor tabs, and the active editor file. All tree updates are immutable
 * and persisted to localStorage.
 */
export function useProject(): ProjectState {
  const [tree, setTree] = React.useState<ProjectNode>(loadSavedTree);
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(
    () => new Set(DEFAULT_EXPANDED_FOLDERS),
  );
  const [selectedNodeId, setSelectedNodeId] = React.useState(() => {
    const initial = loadSavedTree();
    return findNode(initial, DEFAULT_SELECTED_FILE) ? DEFAULT_SELECTED_FILE : (firstFileId(initial) ?? initial.id);
  });
  const [activeFileId, setActiveFileId] = React.useState(() => {
    const initial = loadSavedTree();
    return findNode(initial, DEFAULT_SELECTED_FILE) ? DEFAULT_SELECTED_FILE : (firstFileId(initial) ?? "");
  });
  const [openTabIds, setOpenTabIds] = React.useState<string[]>(() => {
    const initial = loadSavedTree();
    const first = findNode(initial, DEFAULT_SELECTED_FILE) ? DEFAULT_SELECTED_FILE : firstFileId(initial);
    return first ? [first] : [];
  });

  // Debounced persistence to localStorage.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tree));
      } catch {
        // Ignore quota or privacy-mode storage errors.
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [tree]);

  const toggleFolder = React.useCallback((id: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const collapseAll = React.useCallback(() => {
    setExpandedIds(new Set(["root"]));
  }, []);

  const selectNode = React.useCallback(
    (node: ProjectNode) => {
      setSelectedNodeId(node.id);
      if (node.kind === "file") {
        setActiveFileId(node.id);
        setOpenTabIds((prev) => (prev.includes(node.id) ? prev : [...prev, node.id]));
        const path = findNodePath(tree, node.id);
        if (path.length > 1) {
          setExpandedIds((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const ancestor of path.slice(0, -1)) {
              if (!next.has(ancestor.id)) {
                next.add(ancestor.id);
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      }
    },
    [tree],
  );

  const closeTab = React.useCallback(
    (id: string) => {
      setOpenTabIds((prev) => {
        const index = prev.indexOf(id);
        if (index === -1) return prev;
        const next = prev.filter((tabId) => tabId !== id);
        if (id === activeFileId) {
          const fallback = next[Math.min(index, next.length - 1)] ?? "";
          setActiveFileId(fallback);
          if (fallback) setSelectedNodeId(fallback);
        }
        return next;
      });
    },
    [activeFileId],
  );

  const addNode = React.useCallback(
    (kind: CreateNodeKind, referenceId: string): CreatedNode | null => {
      const reference = findNode(tree, referenceId) ?? tree;
      const parentId =
        reference.kind === "folder"
          ? reference.id
          : (findParentId(tree, reference.id) ?? tree.id);
      const parent = findNode(tree, parentId);

      if (!parent || parent.kind !== "folder") return null;

      const id = createNodeId(parentId);
      const node: ProjectNode =
        kind === "folder"
          ? {
              id,
              name: uniqueChildName(parent, "New Folder"),
              kind: "folder",
              children: [],
            }
          : {
              id,
              name: uniqueChildName(parent, "Untitled", ".swift"),
              kind: "file",
              fileKind: "swift",
              content: NEW_SWIFT_FILE,
            };

      setTree((previous) => insertChild(previous, parentId, node));
      setExpandedIds((previous) => new Set(previous).add(parentId));
      setSelectedNodeId(node.id);
      if (node.kind === "file") {
        setActiveFileId(node.id);
        setOpenTabIds((prev) => (prev.includes(node.id) ? prev : [...prev, node.id]));
      }

      return { id: node.id, kind };
    },
    [tree],
  );

  const renameNode = React.useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setTree((previous) => {
      const parentId = findParentId(previous, id);
      if (parentId) {
        const parent = findNode(previous, parentId);
        const duplicate = (parent?.children ?? []).some(
          (child) => child.id !== id && child.name.toLowerCase() === trimmed.toLowerCase(),
        );
        if (duplicate) return previous;
      }
      return updateNode(previous, id, (node) =>
        node.name === trimmed
          ? node
          : {
              ...node,
              name: trimmed,
              ...(node.kind === "file" ? { fileKind: fileKindForName(trimmed) } : {}),
            },
      );
    });
  }, []);

  const deleteNode = React.useCallback(
    (id: string) => {
      if (id === tree.id) return;

      const nextTree = removeNode(tree, id);
      if (nextTree === tree) return;

      setTree(nextTree);
      setOpenTabIds((prev) => prev.filter((tabId) => !!findNode(nextTree, tabId)));

      setExpandedIds((previous) => {
        const folderIds = collectFolderIds(nextTree);
        const pruned = new Set([...previous].filter((folderId) => folderIds.has(folderId)));
        return pruned.size === previous.size ? previous : pruned;
      });

      if (activeFileId) {
        if (!findNode(nextTree, activeFileId)) {
          const preferred = findNode(nextTree, DEFAULT_SELECTED_FILE);
          const fallback =
            preferred?.kind === "file" ? preferred.id : firstFileId(nextTree);
          setActiveFileId(fallback ?? "");
          setSelectedNodeId(fallback ?? nextTree.id);
          if (fallback) {
            const fallbackPath = findNodePath(nextTree, fallback);
            setExpandedIds((previous) => {
              const next = new Set(previous);
              for (const ancestor of fallbackPath.slice(0, -1)) next.add(ancestor.id);
              return next;
            });
          }
        } else if (!findNode(nextTree, selectedNodeId)) {
          setSelectedNodeId(activeFileId);
          const activePath = findNodePath(nextTree, activeFileId);
          setExpandedIds((previous) => {
            const next = new Set(previous);
            for (const ancestor of activePath.slice(0, -1)) next.add(ancestor.id);
            return next;
          });
        }
      } else if (!findNode(nextTree, selectedNodeId)) {
        setSelectedNodeId(nextTree.id);
      }
    },
    [tree, activeFileId, selectedNodeId],
  );

  const updateFileContent = React.useCallback((id: string, content: string) => {
    setTree((previous) => patchFileContent(previous, id, content));
  }, []);

  const activeFile = React.useMemo(() => {
    if (!activeFileId) return null;
    const node = findNode(tree, activeFileId);
    return node?.kind === "file" ? node : null;
  }, [tree, activeFileId]);

  const activeFilePath = React.useMemo(
    () => (activeFile ? findNodePath(tree, activeFile.id) : []),
    [tree, activeFile],
  );

  const resetProject = React.useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    setTree(PROJECT_TREE);
    setExpandedIds(new Set(DEFAULT_EXPANDED_FOLDERS));
    setSelectedNodeId(DEFAULT_SELECTED_FILE);
    setActiveFileId(DEFAULT_SELECTED_FILE);
    setOpenTabIds([DEFAULT_SELECTED_FILE]);
  }, []);

  return {
    tree,
    expandedIds,
    selectedNodeId,
    activeFileId,
    openTabIds,
    activeFile,
    activeFilePath,
    toggleFolder,
    collapseAll,
    selectNode,
    closeTab,
    addNode,
    renameNode,
    deleteNode,
    updateFileContent,
    resetProject,
  };
}
