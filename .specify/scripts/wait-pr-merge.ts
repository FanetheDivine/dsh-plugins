#!/usr/bin/env node
// PR 合并轮询脚本：克制输出等待 PR 合并，并监测关闭、冲突、落后基线、CI 失败、Draft、规则阻断、基线不匹配与评审反馈。
import {
  computeIsBehindFallback,
  createPRBaseline,
  createPRPollCache,
  evaluatePrMerge,
  type PRBaseline,
  type PRPollCache,
  type PRViewDoc,
} from './pr-poll-lib.ts';
import { checkGitBehind, firstLine, parsePositiveInt, runCmd, sleepMs } from './proc-lib.ts';

/** 帮助文本。 */
const HELP = [
  'Wait for a PR to be merged or hit any PR exception.',
  '',
  'Usage: node .specify/scripts/wait-pr-merge.ts [--initial-interval SEC] [--long-interval SEC] [--switch-after SEC] [--max-errors N] [--base-branch NAME] <PR>',
  '',
  'Prints one terminal token to stdout: MERGED, CLOSED <closedAt>, BASE_MISMATCH <branch>, CONFLICTING, DRAFT, BEHIND, FEEDBACK, CHECKS_FAILED, or BLOCKED.',
  'WORKTREE_GH overrides gh.',
].join('\n');

/** 查询 `gh pr view` 的 JSON 字段列表。 */
const PR_VIEW_FIELDS =
  'state,isDraft,mergedAt,closedAt,mergeable,mergeStateStatus,baseRefName,baseRefOid,headRefName,headRefOid,reviewDecision,reviews,comments,statusCheckRollup,url';

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: [wait-pr-merge] ${message}\n`);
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

/** 运行 PR 合并与异常监测轮询循环。 */
async function main(): Promise<void> {
  const gh = process.env.WORKTREE_GH || 'gh';
  let initialInterval = 10;
  let longInterval = 30;
  let switchAfter = 300;
  let maxErrors = 5;
  let baseBranch = '';
  let pr = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--initial-interval') {
      const value = args[i + 1];
      if (!value) die('--initial-interval requires a value');
      initialInterval = parsePositiveInt(value, '--initial-interval', die);
      i += 1;
    } else if (arg === '--long-interval') {
      const value = args[i + 1];
      if (!value) die('--long-interval requires a value');
      longInterval = parsePositiveInt(value, '--long-interval', die);
      i += 1;
    } else if (arg === '--switch-after') {
      const value = args[i + 1];
      if (!value) die('--switch-after requires a value');
      switchAfter = parsePositiveInt(value, '--switch-after', die);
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
  let cache = createPRPollCache();
  const baseCount = Object.keys(baseline.feedbackMap).length;
  const baseLabel = baseline.expectedBaseBranch || 'unknown';

  process.stderr.write(
    `[wait-pr-merge] waiting for PR #${pr} merge or exceptions (base=${baseLabel}, baseline=${baseCount}, interval=${initialInterval}s/${longInterval}s)\n`,
  );

  const startMs = Date.now();
  let prevSig = '';
  let errors = 0;

  while (true) {
    const viewRes = runCmd(gh, ['pr', 'view', pr, '--json', PR_VIEW_FIELDS]);
    if (viewRes.status !== 0) {
      const errMsg = firstLine(viewRes.stderr) || `exit ${viewRes.status}`;
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-pr-merge] query failed, retrying: ${errMsg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive query errors: ${errMsg}`);
      }
    } else {
      let doc: PRViewDoc | undefined;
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
          process.stderr.write(`[wait-pr-merge] invalid response, retrying: ${msg}\n`);
        }
        if (errors >= maxErrors) {
          die(`aborted after ${maxErrors} consecutive parse errors: ${msg}`);
        }
      }

      if (doc) {
        const isBehind = resolveIsBehind(doc, baseline, cache);
        const outcome = evaluatePrMerge(doc, baseline, cache, isBehind, pr);
        cache = outcome.nextCache;

        if (outcome.kind === 'done') {
          if (outcome.detail) {
            process.stderr.write(`${outcome.detail}\n`);
          }
          process.stdout.write(`${outcome.token}\n`);
          process.exit(0);
        }

        errors = 0;
        if (outcome.signature !== prevSig) {
          process.stderr.write(`[wait-pr-merge] ${outcome.summary}\n`);
          prevSig = outcome.signature;
        }
      }
    }

    const elapsedSec = (Date.now() - startMs) / 1000;
    const sleepSec = elapsedSec < switchAfter ? initialInterval : longInterval;
    await sleepMs(sleepSec * 1000);
  }
}

await main();
