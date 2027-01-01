#!/usr/bin/env node
// 注册专用隔离测试工作区并校验路径不与 ~/.dsh 或仓库重叠。关键导出：registerWorkspace、RegisterWorkspaceParams。
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizePathForCompare, pathsOverlap, resolveRealPathWithAncestors } from './rdt-lib.ts';

/** 帮助文本。 */
const HELP = [
  '注册专用隔离测试工作区到 profile 的 test-storage/workspace.json。',
  '用法: node .agents/skills/real-device-test/scripts/register-workspace.ts <profile目录> <测试工作区绝对路径> <插件仓库绝对路径>',
].join('\n');

/** 工作区注册参数。 */
export interface RegisterWorkspaceParams {
  profileDir: string;
  workspace: string;
  repo: string;
  primaryRepo?: string;
}

/** 将专用隔离测试工作区写入 profile 的 workspace.json，并在写入前校验路径不与 ~/.dsh 或仓库重叠。 */
export function registerWorkspace(params: RegisterWorkspaceParams): {
  workspaceId: string;
  storedPath: string;
  sessionCount: number;
} {
  const pdirAbs = resolveRealPathWithAncestors(params.profileDir);
  const workspaceAbs = resolveRealPathWithAncestors(params.workspace);
  const repoAbs = resolveRealPathWithAncestors(params.repo);
  const primaryRepoAbs = params.primaryRepo ? resolveRealPathWithAncestors(params.primaryRepo) : '';

  const userDsh = normalizePathForCompare(
    resolveRealPathWithAncestors(path.join(homedir(), '.dsh')),
  );
  const pdirNorm = normalizePathForCompare(pdirAbs);
  const wsNorm = normalizePathForCompare(workspaceAbs);
  const repoRoots = [normalizePathForCompare(repoAbs)];
  if (primaryRepoAbs) {
    const primaryNorm = normalizePathForCompare(primaryRepoAbs);
    if (!repoRoots.includes(primaryNorm)) repoRoots.push(primaryNorm);
  }

  if (pathsOverlap(pdirNorm, userDsh)) {
    throw new Error(`拒绝注册：profile 目录 (${pdirAbs}) 严禁与用户目录 (${userDsh}) 重叠`);
  }
  for (const rootNorm of repoRoots) {
    if (pathsOverlap(pdirNorm, rootNorm)) {
      throw new Error(`拒绝注册：profile 目录 (${pdirAbs}) 严禁与插件仓库 (${rootNorm}) 重叠`);
    }
    if (pathsOverlap(wsNorm, rootNorm)) {
      throw new Error(
        `拒绝注册测试工作区：${workspaceAbs} 与插件仓库 ${rootNorm} 重叠，严禁使用项目自身作为测试工作区`,
      );
    }
  }

  mkdirSync(workspaceAbs, { recursive: true });
  const workspaceId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const storedPath =
    process.platform === 'win32' ? workspaceAbs.replace(/\//g, '\\') : workspaceAbs;
  const now = new Date().toISOString();

  const sessionIds: string[] = [];
  const sessRoot = path.join(pdirAbs, 'test-sessions');
  if (existsSync(sessRoot)) {
    for (const slug of readdirSync(sessRoot)) {
      if (!slug.includes(path.basename(workspaceAbs))) continue;
      const dir = path.join(sessRoot, slug);
      if (!statSync(dir).isDirectory()) continue;
      for (const s of readdirSync(dir)) sessionIds.push(s);
    }
  }

  const storageDir = path.join(pdirAbs, 'test-storage');
  mkdirSync(storageDir, { recursive: true });
  const file = path.join(storageDir, 'workspace.json');

  interface WorkspaceDoc {
    unit?: { name: string; version: number };
    version?: number;
    global?: {
      initialized?: boolean;
      workspaceIds?: string[];
      archivedSessionIds?: string[];
      pinnedSessionIds?: string[];
      defaultWorkspaceId?: string;
    };
    tables?: {
      workspaces?: Record<
        string,
        {
          path: string;
          title: string;
          sessionIds: string[];
          createdAt: string;
          updatedAt: string;
        }
      >;
    };
  }

  let doc: WorkspaceDoc = {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: {} },
  };
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        doc = parsed as WorkspaceDoc;
      }
    } catch {
      // 文件为空或损坏时重建
    }
  }
  doc.unit = { name: 'workspace', version: 2 };
  delete doc.version;
  doc.global ??= { workspaceIds: [] };
  doc.global.initialized = true;
  doc.tables ??= { workspaces: {} };
  doc.tables.workspaces ??= {};
  doc.global.workspaceIds = [workspaceId];
  delete doc.global.defaultWorkspaceId;
  doc.tables.workspaces = {
    [workspaceId]: {
      path: storedPath,
      title: path.basename(workspaceAbs),
      sessionIds,
      createdAt: now,
      updatedAt: now,
    },
  };
  writeFileSync(file, JSON.stringify(doc, null, 2), 'utf8');
  return { workspaceId, storedPath, sessionCount: sessionIds.length };
}

/** 独立 CLI 入口。 */
function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const [pdir, workspaceIn, repoIn] = args;
  const repoCheck = repoIn ?? process.env.RDT_REPO;
  if (!pdir || !workspaceIn || !repoCheck) {
    process.stderr.write(
      '用法: node .agents/skills/real-device-test/scripts/register-workspace.ts <profile目录> <测试工作区绝对路径> <插件仓库绝对路径>\n',
    );
    process.exit(1);
  }
  const res = registerWorkspace({
    profileDir: pdir,
    workspace: workspaceIn,
    repo: repoCheck,
    ...(process.env.RDT_PRIMARY_REPO ? { primaryRepo: process.env.RDT_PRIMARY_REPO } : {}),
  });
  console.log(
    `已注册隔离测试工作区 ${res.workspaceId} ${res.storedPath}，包含 ${res.sessionCount} 个会话`,
  );
}

/** 规范化脚本路径以判断是否作为 CLI 主入口直接执行（兼容符号链接与 Windows 盘符大小写）。 */
function isMainEntry(metaUrl: string): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  const norm = (target: string): string => {
    let resolved: string;
    try {
      resolved = realpathSync.native(target);
    } catch {
      resolved = path.resolve(target);
    }
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(invoked) === norm(fileURLToPath(metaUrl));
}

if (isMainEntry(import.meta.url)) {
  main();
}
