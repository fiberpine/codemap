import type { SourceFile } from "../types";

export interface FileTreeNode {
  kind: "dir" | "file";
  name: string;
  path: string;
  children?: FileTreeNode[];
}

export function buildFileTree(files: SourceFile[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    let level = root;
    let accum = "";

    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      accum = accum ? `${accum}/${part}` : part;
      const isFile = p === parts.length - 1;

      if (isFile) {
        level.push({
          kind: "file",
          name: part,
          path: file.path,
        });
      } else {
        let dir = level.find((n) => n.kind === "dir" && n.name === part);
        if (!dir) {
          dir = { kind: "dir", name: part, path: accum, children: [] };
          level.push(dir);
        }
        level = dir.children!;
      }
    }
  }

  const sortNodes = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

export function getAncestorDirs(filePath: string): string[] {
  const parts = filePath.split("/").filter(Boolean);
  const dirs: string[] = [];
  let accum = "";
  for (let i = 0; i < parts.length - 1; i++) {
    accum = accum ? `${accum}/${parts[i]}` : parts[i];
    dirs.push(accum);
  }
  return dirs;
}

export function basename(filePath: string): string {
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}
