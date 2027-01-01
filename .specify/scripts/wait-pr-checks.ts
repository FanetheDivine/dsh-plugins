#!/usr/bin/env node
// PR CI 轮询脚本：克制输出等待全部 CI 检查完成，并同步监测冲突、落后基线、Draft、关闭、基线不匹配与评审反馈。
import {
  computeIsBehindFallback,
  createPRBaseline,
  createPRPollCache,
  evaluatePrChecks,
  type PRBaseline,
  type PRPollCache,
  type PRViewDoc,
} from './pr-poll-lib.ts';
import { checkGitBehind, firstLine, parsePositiveInt, runCmd, sleepMs } from './proc-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Wait for all CI checks of a PR to finish while monitoring all PR exceptions.',
  '',
  'Usage: node .specify/scripts/wait-pr-checks.ts [--interval SEC] [--max-errors N] [--base-branch NAME] <PR>',
  '',
  'Exits 0 on PASS or MERGED, non-zero otherwise. WORKTREE_GH overrides gh.',
].join('\n');

/** 查询 `gh pr view` 的 JSON 字段列表。 */
const PR_VIEW_FIELDS =
  'state,isDraft,mergeable,mergeStateStatus,baseRefName,baseRefOid,headRefName,headRefOid,reviewDecision,reviews,comments,closedAt,mergedAt,url';

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: [wait-pr-checks] ${message}\n`);
  process.exit(1);
}

/** 计算当前 PR 是否落后主分支，并将同一对 SHA 的结果缓存在内存中。 */
function resolveIsBehind(doc: PRViewDoc, baseline: PRBaseline, cache: PRPollCache): boolean {
  if (String(doc.mergeStateStatus ?? '') === 'BEHIND') return true;
  const baseOid = String(doc.baseRefOid ?? '');
  const headOid = String(doc.headRefOid ?? '');
  if (!baseOid || !headOid) return false;
  if (cache.checkedBaseOid === baseOid && cache.checkedHeadOid === headOid) {
    return cache.isBehind;
  }
  const gitResult = checkGitBehind(
    baseOid,
    headOid,
    String(doc.baseRefName ?? ''),
    String(doc.headRefName ?? ''),
  );
  const behind = gitResult ?? computeIsBehindFallback(doc, baseline);
  cache.checkedBaseOid = baseOid;
  cache.checkedHeadOid = headOid;
  cache.isBehind = behind;
  return behind;
}

/** 运行 PR 检查轮询循环。 */
async function main(): Promise<void> {
  const gh = process.env.WORKTREE_GH || 'gh';
  let interval = 15;
  let maxErrors = 5;
  let baseBranch = '';
  let pr = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--interval') {
      const value = args[i + 1];
      if (!value) die('--interval requires a value');
      interval = parsePositiveInt(value, '--interval', die);
      i += 1;
    } else if (arg === '--max-errors') {
      const value = args[i + 1];
      if (!value) die('--max-errors requires a value');
      maxErrors = parsePositiveInt(value, '--max-errors', die);
      i += 1;
    } else if (arg === '--base-branch') {
      const value = args[i + 1];
      if (!value) die('--base-branch requires a value');
      baseBranch = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else if (arg.startsWith('-')) {
      die(`unknown argument: ${arg}`);
    } else {
      if (pr) die(`unexpected argument: ${arg}`);
      pr = arg;
    }
  }

  if (!pr) die('PR number, URL, or branch is required');

  const initRes = runCmd(gh, ['pr', 'view', pr, '--json', PR_VIEW_FIELDS]);
  if (initRes.status !== 0) {
    die(
      `failed to read initial PR #${pr} baseline: ${firstLine(initRes.stderr) || 'unknown error'}`,
    );
  }
  let initDoc: PRViewDoc;
  try {
    const parsed: unknown = JSON.parse(initRes.stdout);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('expected JSON object');
    }
    initDoc = parsed as PRViewDoc;
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).replace(/[\r\n]+/g, ' ');
    die(`failed to parse initial PR #${pr} baseline: ${msg}`);
  }

  const baseline = createPRBaseline(initDoc, baseBranch);
  const cache = createPRPollCache();

  process.stdout.write(`[wait-pr-checks] waiting for PR #${pr} checks (interval=${interval}s)\n`);

  let prevSig = '';
  let errors = 0;

  while (true) {
    const viewRes = runCmd(gh, ['pr', 'view', pr, '--json', PR_VIEW_FIELDS]);
    if (viewRes.status !== 0) {
      const errMsg = firstLine(viewRes.stderr) || `exit ${viewRes.status}`;
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-pr-checks] query failed, retrying: ${errMsg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive query errors: ${errMsg}`);
      }
      await sleepMs(interval * 1000);
      continue;
    }

    let doc: PRViewDoc;
    try {
      const parsed: unknown = JSON.parse(viewRes.stdout);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('expected JSON object');
      }
      doc = parsed as PRViewDoc;
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).replace(/[\r\n]+/g, ' ');
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-pr-checks] invalid response, retrying: ${msg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive parse errors: ${msg}`);
      }
      await sleepMs(interval * 1000);
      continue;
    }

    const checksRes = runCmd(gh, ['pr', 'checks', pr, '--json', 'bucket,name,state,link']);
    const isBehind = resolveIsBehind(doc, baseline, cache);
    const outcome = evaluatePrChecks(doc, baseline, isBehind, pr, {
      rc: checksRes.status,
      rawStdout: checksRes.stdout,
      rawStderr: checksRes.stderr,
    });

    switch (outcome.kind) {
      case 'query_error': {
        errors += 1;
        if (errors === 1) {
          process.stderr.write(`[wait-pr-checks] query failed, retrying: ${outcome.message}\n`);
        }
        if (errors >= maxErrors) {
          die(`aborted after ${maxErrors} consecutive query errors: ${outcome.message}`);
        }
        break;
      }
      case 'parse_error': {
        errors += 1;
        if (errors === 1) {
          process.stderr.write(`[wait-pr-checks] invalid response, retrying: ${outcome.message}\n`);
        }
        if (errors >= maxErrors) {
          die(`aborted after ${maxErrors} consecutive parse errors: ${outcome.message}`);
        }
        break;
      }
      case 'empty': {
        errors = 0;
        if (prevSig !== 'NO_CHECKS') {
          process.stdout.write('[wait-pr-checks] no checks reported yet, waiting...\n');
          prevSig = 'NO_CHECKS';
        }
        break;
      }
      case 'merged': {
        process.stdout.write(`${outcome.message}\n`);
        process.exit(0);
        break;
      }
      case 'exception': {
        process.stdout.write(`${outcome.message}\n`);
        process.exit(1);
        break;
      }
      case 'passed': {
        process.stdout.write(`[wait-pr-checks] PASS: ${outcome.count} check(s) completed\n`);
        process.exit(0);
        break;
      }
      case 'failed': {
        process.stdout.write(`${outcome.lines.join('\n')}\n`);
        process.exit(1);
        break;
      }
      case 'pending': {
        errors = 0;
        if (outcome.signature !== prevSig) {
          process.stdout.write(`[wait-pr-checks] ${outcome.summary}\n`);
          prevSig = outcome.signature;
        }
        break;
      }
    }

    await sleepMs(interval * 1000);
  }
}

await main();
