#!/usr/bin/env node
// Worktree 清理脚本：校验已注册关联 worktree，按 --merged 或 --abandon 清理本地目录、分支及远程资源。
import { existsSync, rmSync, statSync } from 'node:fs';

import {
  commandExists,
  emitKeyValues,
  normalizeComparePath,
  resolveRealPath,
  runCmd,
  runGit,
} from './proc-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Remove a feature worktree and its branches after the feature is finished.',
  '',
  'Usage: node .specify/scripts/finish-worktree.ts [--json] (--merged | --abandon) --path WORKTREE_PATH',
  '',
  'Exit codes: 0 success, 5 local cleaned with remote/PR warnings, 1 error. WORKTREE_GH overrides gh.',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

/** 执行 worktree 与分支清理。 */
function main(): void {
  const gh = process.env.WORKTREE_GH || 'gh';
  let json = false;
  let abandon = false;
  let merged = false;
  let rawPath = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (arg === '--abandon') {
      abandon = true;
    } else if (arg === '--merged') {
      merged = true;
    } else if (arg === '--path') {
      const value = args[i + 1];
      if (!value) die('--path requires a value');
      rawPath = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      die(`unknown argument: ${arg}`);
    }
  }

  if (merged && abandon) die('--merged and --abandon are mutually exclusive');
  if (!rawPath) die('--path is required');
  if (!existsSync(rawPath) || !statSync(rawPath).isDirectory()) {
    die(`worktree path '${rawPath}' does not exist`);
  }
  const wtPath = resolveRealPath(rawPath);
  const wtNorm = normalizeComparePath(wtPath);

  const listRes = runGit(['-C', wtPath, 'worktree', 'list', '--porcelain']);
  if (listRes.status !== 0) {
    die(`worktree path '${wtPath}' is not inside a git repository`);
  }

  let mainWorktree = '';
  let registered = false;
  let first = true;
  for (const raw of listRes.stdout.split(/\r?\n/)) {
    if (!raw.startsWith('worktree ')) continue;
    const entry = resolveRealPath(raw.slice('worktree '.length).trim());
    if (first) {
      first = false;
      mainWorktree = entry;
    } else if (normalizeComparePath(entry) === wtNorm) {
      registered = true;
    }
  }

  if (!mainWorktree) die('cannot determine the primary checkout');
  if (wtNorm === normalizeComparePath(mainWorktree)) {
    die('refusing to remove the primary checkout');
  }
  if (!registered) {
    die(`path '${wtPath}' is not a registered linked worktree`);
  }

  const cwdNorm = normalizeComparePath(resolveRealPath(process.cwd()));
  if (cwdNorm === wtNorm || cwdNorm.startsWith(`${wtNorm}/`)) {
    die(`current directory is inside the worktree; switch to ${mainWorktree} first`);
  }

  const branchName = runGit(['-C', wtPath, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
  const isDetached = !branchName || branchName === 'HEAD';
  let remoteDeleted = false;

  if (!abandon) {
    if (!merged) die('deliver cleanup runs after the PR is merged; pass --merged');
    if (isDetached) die('worktree HEAD is detached; pass --abandon to force discard');
    if (runGit(['-C', wtPath, 'status', '--porcelain']).stdout.trim()) {
      die('worktree has uncommitted changes');
    }
    const upstreamRes = runGit([
      '-C',
      wtPath,
      'rev-parse',
      '--abbrev-ref',
      '--symbolic-full-name',
      '@{u}',
    ]);
    if (upstreamRes.status === 0) {
      const upstream = upstreamRes.stdout.trim();
      const ahead = runGit([
        '-C',
        wtPath,
        'rev-list',
        '--count',
        `${upstream}..HEAD`,
      ]).stdout.trim();
      if (ahead !== '0') {
        die(`branch '${branchName}' has unpushed commits`);
      }
    }
  }

  const removeRes = runGit(
    ['-C', mainWorktree, '-c', 'core.longpaths=true', 'worktree', 'remove', '--force', wtPath],
    { inheritStderr: true },
  );
  if (removeRes.stdout.trim()) {
    process.stderr.write(`${removeRes.stdout.trim()}\n`);
  }
  if (removeRes.status !== 0) {
    // Windows 下深层 node_modules 或短暂句柄占用可能导致 git worktree remove 失败，回退带重试删除
    process.stderr.write(
      'NOTE: git worktree remove failed; falling back to Node.js rmSync with retries\n',
    );
    try {
      rmSync(wtPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch {
      die(`failed to remove worktree directory '${wtPath}'`);
    }
    runGit(['-C', mainWorktree, 'worktree', 'prune']);
  }

  if (!isDetached) {
    const delBranchRes = runGit(['-C', mainWorktree, 'branch', '-D', branchName]);
    if (delBranchRes.status !== 0) {
      die(delBranchRes.stderr.trim() || `failed to delete local branch '${branchName}'`);
    }
  }

  const prClosed: string[] = [];
  const warnings: string[] = [];
  const warn = (message: string): void => {
    process.stderr.write(`WARNING: ${message}\n`);
    warnings.push(message);
  };

  if (abandon && !isDetached) {
    if (!commandExists(gh)) {
      process.stderr.write(
        `NOTE: '${gh}' is not available; skipped closing the PRs of '${branchName}'\n`,
      );
    } else {
      const listPr = runCmd(
        gh,
        [
          'pr',
          'list',
          '--head',
          branchName,
          '--state',
          'open',
          '--json',
          'number',
          '--jq',
          '.[].number',
        ],
        { cwd: mainWorktree },
      );
      if (listPr.status !== 0) {
        warn(`failed to list the PRs of '${branchName}'; close them manually`);
      } else {
        const numbers = listPr.stdout
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (numbers.length === 0) {
          process.stderr.write(`NOTE: no open PR for '${branchName}'\n`);
        } else {
          for (const pr of numbers) {
            const closeRes = runCmd(gh, ['pr', 'close', pr], {
              cwd: mainWorktree,
              inheritStderr: true,
            });
            if (closeRes.status === 0) {
              prClosed.push(pr);
            } else {
              warn(`failed to close PR #${pr}`);
            }
          }
        }
      }
    }
  }

  if (!isDetached) {
    const remoteCheck = runGit(['-C', mainWorktree, 'ls-remote', '--heads', 'origin', branchName]);
    if (remoteCheck.status !== 0) {
      warn(`failed to query remote 'origin'; delete '${branchName}' manually`);
    } else if (!remoteCheck.stdout.trim()) {
      if (abandon) {
        process.stderr.write(`NOTE: remote branch '${branchName}' does not exist\n`);
      }
    } else {
      const pushDel = runGit(
        ['-C', mainWorktree, 'push', '--quiet', 'origin', '--delete', branchName],
        { inheritStderr: true },
      );
      if (pushDel.status === 0) {
        remoteDeleted = true;
        if (!abandon) {
          const verify = runGit(['-C', mainWorktree, 'ls-remote', '--heads', 'origin', branchName]);
          if (verify.status === 0 && verify.stdout.trim()) {
            remoteDeleted = false;
            warn(`remote branch '${branchName}' still exists; delete it manually`);
          }
        }
      } else {
        warn(`failed to delete remote branch '${branchName}'`);
      }
    }
  }

  const warningsStr = warnings.join('; ');
  emitKeyValues(
    [
      ['BRANCH_NAME', branchName],
      ['WORKTREE_PATH', wtPath],
      ['MAIN_WORKTREE', mainWorktree],
      ['ABANDONED', abandon],
      ['REMOTE_DELETED', remoteDeleted],
      ['PR_CLOSED', prClosed.join(',')],
      ['WARNINGS', warningsStr],
    ],
    json,
  );

  if (warnings.length > 0) {
    process.exit(5);
  }
}

main();
