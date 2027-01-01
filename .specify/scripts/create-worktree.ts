#!/usr/bin/env node
// Worktree 创建与占号脚本：同步远程全部分支、推送 <type>/<NNN>-<slug> 占号并创建嵌套 worktree。
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  emitKeyValues,
  normalizeComparePath,
  resolveRealPath,
  runGit,
  toCanonicalPath,
} from './proc-lib.ts';
import {
  featureNumberFromBranch,
  findMaxSpecNumber,
  parseRemoteBranches,
  sanitizeSlug,
  selectClaimOwner,
  specBranchesWithNumber,
} from './spec-number-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Create a feature branch <type>/<NNN>-<short-name> in a nested git worktree at worktrees/<NNN>-<short-name>.',
  '',
  'Usage: node .specify/scripts/create-worktree.ts [--json] [--dry-run] [--no-fetch] [--base-ref REF] [--type TYPE] --short-name NAME',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

/** 从 `.specify/worktree-config.yml` 读取 `base_ref` 配置。 */
function readConfiguredBaseRef(configFile: string): string {
  if (!existsSync(configFile)) return '';
  const content = readFileSync(configFile, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const match = /^base_ref:\s*"?([^"#\s]+)"?/.exec(line.trim());
    if (match?.[1]) return match[1];
  }
  return '';
}

/** 执行 worktree 占号与创建流程。 */
function main(): void {
  let json = false;
  let dryRun = false;
  let fetchRemote = true;
  let baseRef = '';
  let type = 'feat';
  let shortName = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--no-fetch') {
      fetchRemote = false;
    } else if (arg === '--base-ref') {
      const value = args[i + 1];
      if (!value) die('--base-ref requires a value');
      baseRef = value;
      i += 1;
    } else if (arg === '--type') {
      const value = args[i + 1];
      if (!value) die('--type requires a value');
      type = value;
      i += 1;
    } else if (arg === '--short-name') {
      const value = args[i + 1];
      if (!value) die('--short-name requires a value');
      shortName = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      die(`unknown argument: ${arg}`);
    }
  }

  if (runGit(['rev-parse', '--is-inside-work-tree']).status !== 0) {
    die('not inside a git repository');
  }

  const currentRoot = resolveRealPath(runGit(['rev-parse', '--show-toplevel']).stdout.trim());
  const wtList = runGit(['worktree', 'list', '--porcelain']).stdout;
  let mainWorktree = '';
  for (const line of wtList.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      mainWorktree = resolveRealPath(line.slice('worktree '.length).trim());
      break;
    }
  }
  if (!mainWorktree) die('cannot determine the primary worktree');

  // 已在关联特性 worktree 内时直接复用，不嵌套创建
  if (normalizeComparePath(currentRoot) !== normalizeComparePath(mainWorktree)) {
    const branchName = runGit(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    if (!branchName || branchName === 'HEAD') {
      die('HEAD is detached; check out the feature branch first');
    }
    const featureName = branchName.slice(branchName.lastIndexOf('/') + 1);
    const featureNum = featureNumberFromBranch(branchName);
    emitKeyValues(
      [
        ['BRANCH_NAME', branchName],
        ['FEATURE_NUM', featureNum],
        ['FEATURE_NAME', featureName],
        ['FEATURE_DIRECTORY', `specs/${featureName}`],
        ['WORKTREE_PATH', currentRoot],
        ['MAIN_WORKTREE', mainWorktree],
        ['BASE_REF', ''],
        ['CREATED', false],
        ['IN_WORKTREE', true],
        ['CLAIMED', false],
      ],
      json,
    );
    return;
  }

  if (!shortName) die('--short-name is required');
  if (!/^[a-z]+$/.test(type)) {
    die('--type must be lowercase letters (feat, fix, refactor, docs, chore, ...)');
  }
  const slug = sanitizeSlug(shortName);
  if (!slug) die('--short-name produced an empty slug');

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  if (!baseRef) {
    baseRef = readConfiguredBaseRef(path.join(scriptDir, '..', 'worktree-config.yml'));
  }
  if (!baseRef) baseRef = 'origin/main';

  if (fetchRemote) {
    const slashIdx = baseRef.indexOf('/');
    if (slashIdx > 0) {
      const remote = baseRef.slice(0, slashIdx);
      const remotes = runGit(['remote'])
        .stdout.split(/\r?\n/)
        .map((s) => s.trim());
      if (remotes.includes(remote)) {
        const fetchRes = runGit(['fetch', '--quiet', '--prune', remote], { inheritStderr: true });
        if (fetchRes.status !== 0) die(`git fetch ${remote} failed`);
      }
    }
  }

  if (runGit(['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`]).status !== 0) {
    die(`base ref '${baseRef}' not found`);
  }
  const scriptCheck = runGit([
    'ls-tree',
    '--name-only',
    baseRef,
    '--',
    '.specify/scripts/create-worktree.ts',
  ]);
  if (!scriptCheck.stdout.trim()) {
    die(
      `base ref '${baseRef}' has no worktree scripts (.specify/scripts/); commit and push them first`,
    );
  }

  const numberSources: string[] = [];
  const baseSpecs = runGit(['ls-tree', '--name-only', baseRef, '--', 'specs/']);
  if (baseSpecs.status === 0) {
    numberSources.push(...baseSpecs.stdout.split(/\r?\n/).filter(Boolean));
  }
  const localSpecsDir = path.join(mainWorktree, 'specs');
  if (existsSync(localSpecsDir)) {
    numberSources.push(...readdirSync(localSpecsDir));
  }
  const allRefs = runGit([
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/heads',
    'refs/remotes',
  ]);
  if (allRefs.status === 0) {
    numberSources.push(...allRefs.stdout.split(/\r?\n/).filter(Boolean));
  }

  const max = findMaxSpecNumber(numberSources);

  /** 释放已占用的远程与本地分支。 */
  const releaseClaim = (branch: string): void => {
    runGit(['-C', mainWorktree, 'push', '--quiet', 'origin', '--delete', branch]);
    runGit(['-C', mainWorktree, 'branch', '-D', branch]);
  };

  let featureNum = '';
  let featureName = '';
  let branchName = '';
  let claimed = false;

  if (dryRun) {
    featureNum = String(max + 1).padStart(3, '0');
    featureName = `${featureNum}-${slug}`;
    branchName = `${type}/${featureName}`;
  } else {
    let next = max + 1;
    for (let attempt = 1; ; attempt += 1) {
      if (attempt > 10) {
        die('could not claim a free spec number after 10 attempts');
      }
      featureNum = String(next).padStart(3, '0');
      featureName = `${featureNum}-${slug}`;
      branchName = `${type}/${featureName}`;
      const candidatePath = toCanonicalPath(path.join(mainWorktree, 'worktrees', featureName));
      if (existsSync(candidatePath)) {
        die(`path '${candidatePath}' already exists`);
      }
      if (
        runGit(['-C', mainWorktree, 'show-ref', '--verify', '--quiet', `refs/heads/${branchName}`])
          .status === 0
      ) {
        die(`branch '${branchName}' already exists`);
      }
      const createBranch = runGit(
        ['-C', mainWorktree, 'branch', '--no-track', branchName, baseRef],
        { inheritStderr: true },
      );
      if (createBranch.status !== 0) die(`failed to create branch '${branchName}'`);

      const pushClaim = runGit(['-C', mainWorktree, 'push', '--quiet', 'origin', branchName], {
        inheritStderr: true,
      });
      if (pushClaim.status !== 0) {
        runGit(['-C', mainWorktree, 'branch', '-D', branchName]);
        die(`failed to push claim branch '${branchName}' to origin`);
      }

      const lsRemote = runGit(['-C', mainWorktree, 'ls-remote', '--heads', 'origin']);
      if (lsRemote.status !== 0) {
        releaseClaim(branchName);
        die("failed to query remote 'origin' for spec-number conflicts");
      }
      const remoteNames = parseRemoteBranches(lsRemote.stdout);
      const sameNumber = specBranchesWithNumber(remoteNames, featureNum);
      const owner = selectClaimOwner(sameNumber);
      if (!owner || owner === branchName) {
        claimed = true;
        break;
      }

      const delRemote = runGit(
        ['-C', mainWorktree, 'push', '--quiet', 'origin', '--delete', branchName],
        { inheritStderr: true },
      );
      runGit(['-C', mainWorktree, 'branch', '-D', branchName]);
      if (delRemote.status !== 0) {
        die(`failed to release conflicting claim branch '${branchName}'`);
      }
      next = Math.max(next, findMaxSpecNumber(remoteNames)) + 1;
    }
  }

  const worktreePath = toCanonicalPath(path.join(mainWorktree, 'worktrees', featureName));
  if (existsSync(worktreePath)) {
    if (claimed) releaseClaim(branchName);
    die(`path '${worktreePath}' already exists`);
  }

  let created = false;
  if (!dryRun) {
    try {
      mkdirSync(path.join(mainWorktree, 'worktrees'), { recursive: true });
    } catch {
      releaseClaim(branchName);
      die(`failed to create worktree at '${worktreePath}'`);
    }
    const addRes = runGit(
      ['-C', mainWorktree, 'worktree', 'add', '--quiet', worktreePath, branchName],
      { inheritStderr: true },
    );
    if (addRes.status !== 0) {
      runGit(['-C', mainWorktree, 'worktree', 'remove', '--force', worktreePath]);
      releaseClaim(branchName);
      die(`failed to create worktree at '${worktreePath}'`);
    }
    created = true;
  }

  emitKeyValues(
    [
      ['BRANCH_NAME', branchName],
      ['FEATURE_NUM', featureNum],
      ['FEATURE_NAME', featureName],
      ['FEATURE_DIRECTORY', `specs/${featureName}`],
      ['WORKTREE_PATH', worktreePath],
      ['MAIN_WORKTREE', mainWorktree],
      ['BASE_REF', baseRef],
      ['CREATED', created],
      ['IN_WORKTREE', false],
      ['CLAIMED', claimed],
    ],
    json,
  );
}

main();
