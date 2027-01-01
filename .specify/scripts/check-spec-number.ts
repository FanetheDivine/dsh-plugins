#!/usr/bin/env node
// Spec 编号唯一性校验脚本：交付前核对远程分支与基线 specs/ 目录是否存在同号冲突。
import { runGit } from './proc-lib.ts';
import {
  featureNumberFromBranch,
  findSpecNumberConflicts,
  parseRemoteBranches,
} from './spec-number-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Check that the spec number of a feature branch is unique across remote branches and base ref specs/.',
  '',
  'Usage: node .specify/scripts/check-spec-number.ts [--json] [--branch NAME] [--base-ref REF]',
  '',
  'Exit codes: 0 unique (or no number), 4 conflict, 1 error.',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

/** 运行编号唯一性校验。 */
function main(): void {
  let json = false;
  let branch = '';
  let baseRef = 'origin/main';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (arg === '--branch') {
      const value = args[i + 1];
      if (!value) die('--branch requires a value');
      branch = value;
      i += 1;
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

  if (!branch) {
    const br = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
    if (br.status !== 0) die('not inside a git repository');
    branch = br.stdout.trim();
  }
  if (branch === 'HEAD') {
    die('HEAD is detached; check out the feature branch first');
  }

  const number = featureNumberFromBranch(branch);
  const printResult = (unique: boolean, skipped: boolean, conflicts: readonly string[]): void => {
    if (json) {
      process.stdout.write(
        `${JSON.stringify({
          BRANCH: branch,
          FEATURE_NUM: number,
          UNIQUE: unique,
          SKIPPED: skipped,
          CONFLICTS: conflicts.join(','),
        })}\n`,
      );
      return;
    }
    process.stdout.write(`BRANCH=${branch}\n`);
    process.stdout.write(`FEATURE_NUM=${number}\n`);
    process.stdout.write(`UNIQUE=${String(unique)}\n`);
    process.stdout.write(`SKIPPED=${String(skipped)}\n`);
    for (const conflict of conflicts) {
      process.stdout.write(`CONFLICT=${conflict}\n`);
    }
  };

  if (!number) {
    printResult(true, true, []);
    return;
  }

  const slashIdx = baseRef.indexOf('/');
  if (slashIdx > 0) {
    const remote = baseRef.slice(0, slashIdx);
    const baseBranch = baseRef.slice(slashIdx + 1);
    const remotes = runGit(['remote'])
      .stdout.split(/\r?\n/)
      .map((s) => s.trim());
    if (remotes.includes(remote)) {
      const fetchRes = runGit(['fetch', '--quiet', remote, baseBranch], { inheritStderr: true });
      if (fetchRes.status !== 0) die(`failed to fetch '${baseRef}'`);
    }
  }

  if (runGit(['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`]).status !== 0) {
    die(`base ref '${baseRef}' not found`);
  }

  const lsRemote = runGit(['ls-remote', '--heads', 'origin']);
  if (lsRemote.status !== 0) die("failed to query remote 'origin'");
  const remoteBranches = parseRemoteBranches(lsRemote.stdout);

  const lsTree = runGit(['ls-tree', '--name-only', baseRef, '--', 'specs/']);
  const baseSpecs =
    lsTree.status === 0
      ? lsTree.stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const conflicts = findSpecNumberConflicts(branch, number, remoteBranches, baseSpecs);
  if (conflicts.length === 0) {
    printResult(true, false, []);
    return;
  }

  printResult(false, false, conflicts);
  process.exit(4);
}

main();
