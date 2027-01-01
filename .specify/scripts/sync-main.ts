#!/usr/bin/env node
// 主工作区 main 分支同步脚本：将主工作区的 main 快进到 origin/main，支持 --prepare 自动整理现场。
import { emitKeyValues, formatCompactTimestamp, runGit, toCanonicalPath } from './proc-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Fast-forward the primary checkout main branch to origin/main.',
  '',
  'Usage: node .specify/scripts/sync-main.ts [--json] [--prepare]',
  '',
  'Exit codes: 0 synced, 2 primary checkout state rejected, 1 other error.',
].join('\n');

/** 输出错误并按指定状态码退出。 */
function fail(code: number, message: string): never {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(code);
}

/** 将主工作区未提交变更（含未跟踪文件）存入 stash。 */
function stashChanges(mainWt: string): boolean {
  const status = runGit(['-C', mainWt, 'status', '--porcelain']);
  if (!status.stdout.trim()) return false;
  const stash = runGit(
    [
      '-C',
      mainWt,
      'stash',
      'push',
      '--quiet',
      '--include-untracked',
      '-m',
      'worktree-finish: save primary checkout changes',
    ],
    { inheritStderr: true },
  );
  if (stash.status !== 0) {
    fail(2, 'failed to stash primary checkout changes');
  }
  return true;
}

/** 解析 git worktree list --porcelain 的第一项作为主工作区路径。 */
function findPrimaryWorktree(): string {
  const res = runGit(['worktree', 'list', '--porcelain']);
  if (res.status !== 0) {
    fail(1, 'not inside a git repository');
  }
  for (const raw of res.stdout.split(/\r?\n/)) {
    if (raw.startsWith('worktree ')) {
      return toCanonicalPath(raw.slice('worktree '.length).trim());
    }
  }
  fail(1, 'cannot determine the primary checkout');
}

/** 执行主工作区同步流程。 */
function main(): void {
  let json = false;
  let prepare = false;
  const args = process.argv.slice(2);
  for (const arg of args) {
    if (arg === '--json') {
      json = true;
    } else if (arg === '--prepare') {
      prepare = true;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      fail(1, `unknown argument: ${arg}`);
    }
  }

  const mainWt = findPrimaryWorktree();
  const branchRes = runGit(['-C', mainWt, 'symbolic-ref', '--quiet', '--short', 'HEAD']);
  const branch = branchRes.status === 0 ? branchRes.stdout.trim() : 'HEAD';

  let stashed = false;
  const tempBranches: string[] = [];

  if (prepare) {
    if (branch === 'HEAD') {
      stashed = stashChanges(mainWt);
      const saved = `wip/detached-${formatCompactTimestamp()}`;
      const br = runGit(['-C', mainWt, 'branch', saved, 'HEAD'], { inheritStderr: true });
      if (br.status !== 0) fail(2, `failed to save detached HEAD on '${saved}'`);
      tempBranches.push(saved);
      const sw = runGit(['-C', mainWt, 'switch', '--quiet', 'main'], { inheritStderr: true });
      if (sw.status !== 0) fail(2, 'failed to switch primary checkout to main');
    } else if (branch !== 'main') {
      stashed = stashChanges(mainWt);
      const sw = runGit(['-C', mainWt, 'switch', '--quiet', 'main'], { inheritStderr: true });
      if (sw.status !== 0) fail(2, 'failed to switch primary checkout to main');
    } else {
      stashed = stashChanges(mainWt);
    }
  } else {
    if (branch !== 'main') {
      fail(2, `primary checkout is not on main (current: ${branch})`);
    }
    const dirty = runGit(['-C', mainWt, 'status', '--porcelain']).stdout.trim();
    if (dirty) {
      fail(2, `primary checkout has uncommitted changes: ${dirty.replace(/\r?\n/g, ' ')}`);
    }
  }

  const fetchRes = runGit(['-C', mainWt, 'fetch', '--quiet', 'origin', 'main'], {
    inheritStderr: true,
  });
  if (fetchRes.status !== 0) {
    fail(1, "failed to fetch 'origin'");
  }

  const before = runGit(['-C', mainWt, 'rev-parse', 'HEAD']).stdout.trim();
  const remoteRes = runGit(['-C', mainWt, 'rev-parse', 'refs/remotes/origin/main']);
  if (remoteRes.status !== 0) {
    fail(1, "'origin/main' does not resolve to a commit");
  }
  const remote = remoteRes.stdout.trim();

  const ancestorRes = runGit(['-C', mainWt, 'merge-base', '--is-ancestor', before, remote]);
  if (ancestorRes.status !== 0) {
    if (!prepare) {
      fail(2, "primary checkout's main has commits not on origin/main");
    }
    const saved = `wip/main-${formatCompactTimestamp()}`;
    const br = runGit(['-C', mainWt, 'branch', saved, before], { inheritStderr: true });
    if (br.status !== 0) fail(2, `failed to save main commits on '${saved}'`);
    tempBranches.push(saved);
    const resetRes = runGit(['-C', mainWt, 'reset', '--quiet', '--hard', remote], {
      inheritStderr: true,
    });
    if (resetRes.status !== 0) fail(2, 'failed to reset main to origin/main');
  }

  const current = runGit(['-C', mainWt, 'rev-parse', 'HEAD']).stdout.trim();
  if (current !== remote) {
    const pullRes = runGit(['-C', mainWt, 'pull', '--quiet', '--ff-only', 'origin', 'main'], {
      inheritStderr: true,
    });
    if (pullRes.status !== 0) fail(1, 'git pull --ff-only failed');
  }

  const after = runGit(['-C', mainWt, 'rev-parse', 'HEAD']).stdout.trim();
  const updated = before !== after;

  emitKeyValues(
    [
      ['MAIN_WORKTREE', mainWt],
      ['BEFORE_COMMIT', before],
      ['MAIN_COMMIT', after],
      ['UPDATED', updated],
      ['STASHED', stashed],
      ['TEMP_BRANCH', tempBranches.join(',')],
    ],
    json,
  );
}

main();
