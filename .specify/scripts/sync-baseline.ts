#!/usr/bin/env node
// 基线同步脚本：拉取 origin 并把基线分支合入当前特性分支，随后更新依赖锁文件。
import { commandExists, emitKeyValues, runCmd, runGit } from './proc-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Merge the latest base branch into the current feature branch before pushing.',
  '',
  'Usage: node .specify/scripts/sync-baseline.ts [--json] [--no-install] [--base-ref REF]',
  '',
  'Exit codes: 0 synced, 3 merge conflicts to resolve, 1 other error.',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

/** 运行基线同步流程。 */
function main(): void {
  let json = false;
  let install = true;
  let baseRef = 'origin/main';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (arg === '--no-install') {
      install = false;
    } else if (arg === '--base-ref') {
      const value = args[i + 1];
      if (!value) die('--base-ref requires a value');
      baseRef = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      die(`unknown argument: ${arg}`);
    }
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branchRes.status !== 0) die('not inside a git repository');
  const branch = branchRes.stdout.trim();
  if (branch === 'HEAD') {
    die('HEAD is detached; check out the feature branch first');
  }

  const hasMergeHead = (): boolean =>
    runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0;

  if (!hasMergeHead()) {
    const dirty = runGit(['status', '--porcelain', '--untracked-files=no']).stdout.trim();
    if (dirty) {
      die('working tree has uncommitted changes; commit them before syncing');
    }
  }

  const emit = (
    baseCommit: string,
    merged: boolean,
    installed: boolean,
    lockfileChanged: boolean,
    synced: boolean,
  ): void => {
    emitKeyValues(
      [
        ['BRANCH', branch],
        ['BASE_REF', baseRef],
        ['BASE_COMMIT', baseCommit],
        ['MERGED', merged],
        ['INSTALLED', installed],
        ['LOCKFILE_CHANGED', lockfileChanged],
        ['SYNCED', synced],
      ],
      json,
    );
  };

  let installed = false;
  const installDeps = (): void => {
    if (!install) return;
    if (!commandExists('pnpm')) {
      die("'pnpm' is not on PATH; rerun with --no-install or install pnpm");
    }
    const res = runCmd('pnpm', ['install', '--reporter=silent'], { inheritStderr: true });
    if (res.status !== 0) {
      const stdoutTail = res.stdout.trim().split(/\r?\n/).slice(-20).join('\n');
      if (stdoutTail) process.stderr.write(`${stdoutTail}\n`);
      die(`dependency install failed while syncing '${baseRef}'`);
    }
    installed = true;
  };

  const isLockfileChanged = (): boolean =>
    Boolean(runGit(['status', '--porcelain', '--', 'pnpm-lock.yaml']).stdout.trim());

  const slashIdx = baseRef.indexOf('/');
  const remoteName = slashIdx > 0 ? baseRef.slice(0, slashIdx) : 'origin';
  const remotes = runGit(['remote'])
    .stdout.split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const fetchTarget = remotes.includes(remoteName) ? remoteName : 'origin';
  const fetchRes = runGit(['fetch', '--quiet', fetchTarget], { inheritStderr: true });
  if (fetchRes.status !== 0) die(`failed to fetch '${fetchTarget}'`);

  const baseCommitRes = runGit(['rev-parse', '--verify', `${baseRef}^{commit}`]);
  if (baseCommitRes.status !== 0) die(`'${baseRef}' does not resolve to a commit`);
  const baseCommit = baseCommitRes.stdout.trim();

  const readUnmerged = (): string =>
    runGit(['diff', '--name-only', '--diff-filter=U']).stdout.trim();

  if (hasMergeHead()) {
    const unmerged = readUnmerged();
    if (unmerged) {
      emit(baseCommit, false, false, false, false);
      process.exit(3);
    }
    const commitRes = runGit(['commit', '--quiet', '--no-edit'], { inheritStderr: true });
    if (commitRes.status !== 0) die('failed to complete the in-progress merge');
    installDeps();
    emit(baseCommit, true, installed, isLockfileChanged(), true);
    return;
  }

  if (runGit(['merge-base', '--is-ancestor', baseCommit, 'HEAD']).status === 0) {
    installDeps();
    emit(baseCommit, false, installed, isLockfileChanged(), true);
    return;
  }

  const mergeRes = runGit(['merge', '--no-edit', '--quiet', baseRef], { inheritStderr: true });
  if (mergeRes.status !== 0) {
    const unmerged = readUnmerged();
    if (unmerged) {
      process.stderr.write(`CONFLICT:\n${unmerged}\n`);
      emit(baseCommit, false, false, false, false);
      process.exit(3);
    }
    die(`failed to merge '${baseRef}'`);
  }

  installDeps();
  emit(baseCommit, true, installed, isLockfileChanged(), true);
}

main();
