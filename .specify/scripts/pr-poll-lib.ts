// PR 轮询纯逻辑库，提供 9 类终态判定与 rollup 分类。关键导出：createPRBaseline、createPRPollCache、isBotAuthor、isEmptyApproval、buildFeedbackMap、hasFeedbackChange、computeIsBehindFallback、classifyStatusCheckRollup、evaluatePrChecks、evaluatePrMerge。

/** GitHub 评审或评论作者信息。 */
export interface PRAuthor {
  login?: string | null;
  is_bot?: boolean | null;
}

/** GitHub PR 评审条目。 */
export interface PRReviewItem {
  id?: string | null;
  state?: string | null;
  body?: string | null;
  submittedAt?: string | null;
  author?: PRAuthor | null;
}

/** GitHub PR 评论条目。 */
export interface PRCommentItem {
  id?: string | null;
  body?: string | null;
  createdAt?: string | null;
  author?: PRAuthor | null;
}

/** GitHub PR 检查条目（兼容 `gh pr checks`、`CheckRun` 与 `StatusContext`）。 */
export interface PRCheckLikeItem {
  __typename?: string | null;
  name?: string | null;
  context?: string | null;
  workflowName?: string | null;
  bucket?: string | null;
  status?: string | null;
  conclusion?: string | null;
  state?: string | null;
  detailsUrl?: string | null;
  targetUrl?: string | null;
  link?: string | null;
}

/** `gh pr view --json ...` 返回的 PR 视图结构。 */
export interface PRViewDoc {
  state?: string | null;
  isDraft?: boolean | null;
  mergedAt?: string | null;
  closedAt?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  baseRefName?: string | null;
  baseRefOid?: string | null;
  headRefName?: string | null;
  headRefOid?: string | null;
  reviewDecision?: string | null;
  reviews?: readonly PRReviewItem[] | null;
  comments?: readonly PRCommentItem[] | null;
  statusCheckRollup?: readonly PRCheckLikeItem[] | null;
  url?: string | null;
}

/** 启动轮询时采集的初始 PR 基线。 */
export interface PRBaseline {
  reviewDecision: string;
  expectedBaseBranch: string;
  baseRefOid: string;
  headRefOid: string;
  feedbackMap: Record<string, string>;
}

/** 跨轮次复用的轻量状态缓存。 */
export interface PRPollCache {
  checkedBaseOid: string;
  checkedHeadOid: string;
  isBehind: boolean;
  blockedStreak: number;
}

/** `statusCheckRollup` 分类汇总结果。 */
export interface RollupSummary {
  passed: number;
  pending: string[];
  failed: string[];
  total: number;
}

/** `wait-pr-checks.ts` 单轮判定结果。 */
export type PrChecksOutcome =
  | { kind: 'merged'; message: string }
  | { kind: 'exception'; token: string; message: string }
  | { kind: 'empty' }
  | { kind: 'query_error'; message: string }
  | { kind: 'parse_error'; message: string }
  | { kind: 'failed'; lines: string[] }
  | { kind: 'passed'; count: number }
  | { kind: 'pending'; signature: string; summary: string };

/** `wait-pr-merge.ts` 单轮判定结果。 */
export type PrMergeOutcome =
  | { kind: 'done'; token: string; detail: string; nextCache: PRPollCache }
  | { kind: 'waiting'; signature: string; summary: string; nextCache: PRPollCache };

/** 判断评审或评论作者是否为 bot 账号。 */
export function isBotAuthor(item: { author?: PRAuthor | null } | null | undefined): boolean {
  const author = item && typeof item === 'object' ? item.author : null;
  if (!author || typeof author !== 'object') return false;
  if (author.is_bot === true) return true;
  return /\[bot\]$/i.test(String(author.login ?? ''));
}

/** 判断评审是否为无正文的纯 APPROVED 审批。 */
export function isEmptyApproval(item: PRReviewItem | null | undefined): boolean {
  return (
    String(item?.state ?? '').toUpperCase() === 'APPROVED' && String(item?.body ?? '').trim() === ''
  );
}

/** 构建过滤 bot 与无正文 APPROVED 后的评审/评论内容映射。 */
export function buildFeedbackMap(
  doc: Pick<PRViewDoc, 'reviews' | 'comments'>,
): Record<string, string> {
  const map: Record<string, string> = {};
  const reviews = Array.isArray(doc.reviews) ? doc.reviews : [];
  reviews.forEach((item, idx) => {
    if (isBotAuthor(item) || isEmptyApproval(item)) return;
    const login = String(item?.author?.login ?? '');
    const ts = String(item?.submittedAt ?? '');
    const key = item?.id ? `review:${item.id}` : `review:${idx}:${login}:${ts}`;
    map[key] = `${String(item?.state ?? '')}|${String(item?.body ?? '')}`;
  });
  const comments = Array.isArray(doc.comments) ? doc.comments : [];
  comments.forEach((item, idx) => {
    if (isBotAuthor(item)) return;
    const login = String(item?.author?.login ?? '');
    const ts = String(item?.createdAt ?? '');
    const key = item?.id ? `comment:${item.id}` : `comment:${idx}:${login}:${ts}`;
    map[key] = `COMMENT|${String(item?.body ?? '')}`;
  });
  return map;
}

/** 从首次 PR 视图构建轮询基线。 */
export function createPRBaseline(doc: PRViewDoc, expectedBaseOverride = ''): PRBaseline {
  return {
    reviewDecision: String(doc.reviewDecision ?? ''),
    expectedBaseBranch: expectedBaseOverride || String(doc.baseRefName ?? ''),
    baseRefOid: String(doc.baseRefOid ?? ''),
    headRefOid: String(doc.headRefOid ?? ''),
    feedbackMap: buildFeedbackMap(doc),
  };
}

/** 初始化空的跨轮状态缓存。 */
export function createPRPollCache(): PRPollCache {
  return {
    checkedBaseOid: '',
    checkedHeadOid: '',
    isBehind: false,
    blockedStreak: 0,
  };
}

/** 比较当前 PR 评审/评论与基线，检测新增、正文编辑及新转 CHANGES_REQUESTED。 */
export function hasFeedbackChange(
  doc: PRViewDoc,
  baseline: PRBaseline,
): { changed: boolean; reason: string; currentFeedback: Record<string, string> } {
  const currentFeedback = buildFeedbackMap(doc);
  const feedbackChanged = Object.entries(currentFeedback).some(
    ([key, value]) =>
      !Object.hasOwn(baseline.feedbackMap, key) || baseline.feedbackMap[key] !== value,
  );
  const reviewDecision = String(doc.reviewDecision ?? '');
  const decisionChanged =
    reviewDecision === 'CHANGES_REQUESTED' && baseline.reviewDecision !== 'CHANGES_REQUESTED';
  return {
    changed: decisionChanged || feedbackChanged,
    reason: decisionChanged ? 'reviewDecision=CHANGES_REQUESTED' : 'new or updated review/comment',
    currentFeedback,
  };
}

/** 在无法经本地 git 核验祖先关系时，依据基线 SHA 变化推断是否落后主分支。 */
export function computeIsBehindFallback(doc: PRViewDoc, baseline: PRBaseline): boolean {
  const baseOid = String(doc.baseRefOid ?? '');
  const headOid = String(doc.headRefOid ?? '');
  return Boolean(
    baseline.baseRefOid && baseOid !== baseline.baseRefOid && headOid === baseline.headRefOid,
  );
}

/** 对 `statusCheckRollup` 中的 CheckRun、StatusContext 与 bucket 条目进行分类汇总。 */
export function classifyStatusCheckRollup(
  rollup: readonly unknown[] | null | undefined,
  prefix = '[wait-pr-merge]',
): RollupSummary {
  const list = Array.isArray(rollup) ? rollup : [];
  const failed: string[] = [];
  const pending: string[] = [];
  let passed = 0;

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as PRCheckLikeItem;
    const name = String(item.name ?? item.context ?? item.workflowName ?? '<unnamed>');
    const link = item.detailsUrl || item.targetUrl || item.link || '';
    const linkSuffix = link ? ` ${link}` : '';

    if (typeof item.bucket === 'string') {
      const bucket = item.bucket.toLowerCase();
      if (bucket === 'fail' || bucket === 'cancel') {
        failed.push(`${prefix} FAILED: ${name} (${item.state ?? bucket})${linkSuffix}`);
      } else if (bucket === 'pass' || bucket === 'skipping') {
        passed += 1;
      } else {
        pending.push(name);
      }
      continue;
    }

    if ('status' in item || item.__typename === 'CheckRun') {
      const itemStatus = String(item.status ?? '').toUpperCase();
      const conclusion = String(item.conclusion ?? '').toUpperCase();
      if (itemStatus !== 'COMPLETED' && !conclusion) {
        pending.push(name);
      } else if (conclusion === 'SUCCESS' || conclusion === 'SKIPPED' || conclusion === 'NEUTRAL') {
        passed += 1;
      } else {
        failed.push(
          `${prefix} FAILED: ${name} (${conclusion || itemStatus || 'FAILED'})${linkSuffix}`,
        );
      }
    } else {
      const ctxState = String(item.state ?? '').toUpperCase();
      if (ctxState === 'SUCCESS') {
        passed += 1;
      } else if (ctxState === 'PENDING' || ctxState === 'EXPECTED' || !ctxState) {
        pending.push(name);
      } else {
        failed.push(`${prefix} FAILED: ${name} (${ctxState})${linkSuffix}`);
      }
    }
  }

  return { passed, pending, failed, total: list.length };
}

/** 评估 `wait-pr-checks.ts` 单轮 PR 元数据与 CI 检查结果。 */
export function evaluatePrChecks(
  doc: PRViewDoc,
  baseline: PRBaseline,
  isBehind: boolean,
  prLabel: string,
  checksInput: { rc: number; rawStdout: string; rawStderr: string },
): PrChecksOutcome {
  const state = String(doc.state ?? '');
  const mergeable = String(doc.mergeable ?? '');
  const mergeStateStatus = String(doc.mergeStateStatus ?? '');
  const baseRefName = String(doc.baseRefName ?? '');
  const closedAt = doc.closedAt
    ? String(doc.closedAt)
    : doc.mergedAt
      ? String(doc.mergedAt)
      : 'none';
  const urlSuffix = doc.url ? ` ${doc.url}` : '';

  if (state === 'MERGED') {
    return {
      kind: 'merged',
      message: `[wait-pr-checks] MERGED: PR #${prLabel} is already merged${urlSuffix}`,
    };
  }
  if (state === 'CLOSED') {
    return {
      kind: 'exception',
      token: 'CLOSED',
      message: `[wait-pr-checks] CLOSED: PR #${prLabel} was closed (${closedAt})${urlSuffix}`,
    };
  }
  if (baseline.expectedBaseBranch && baseRefName && baseRefName !== baseline.expectedBaseBranch) {
    return {
      kind: 'exception',
      token: 'BASE_MISMATCH',
      message: `[wait-pr-checks] BASE_MISMATCH: expected ${baseline.expectedBaseBranch}, got ${baseRefName}${urlSuffix}`,
    };
  }
  if (mergeable === 'CONFLICTING' || mergeStateStatus === 'DIRTY') {
    return {
      kind: 'exception',
      token: 'CONFLICTING',
      message: `[wait-pr-checks] CONFLICTING: PR #${prLabel} has merge conflicts with ${baseRefName || 'base'}${urlSuffix}`,
    };
  }
  if (doc.isDraft === true || mergeStateStatus === 'DRAFT') {
    return {
      kind: 'exception',
      token: 'DRAFT',
      message: `[wait-pr-checks] DRAFT: PR #${prLabel} is a draft${urlSuffix}`,
    };
  }
  if (mergeStateStatus === 'BEHIND' || (mergeable !== 'UNKNOWN' && isBehind)) {
    return {
      kind: 'exception',
      token: 'BEHIND',
      message: `[wait-pr-checks] BEHIND: PR #${prLabel} is not synced with latest ${baseRefName || 'base'}${urlSuffix}`,
    };
  }

  const fb = hasFeedbackChange(doc, baseline);
  if (fb.changed) {
    return {
      kind: 'exception',
      token: 'FEEDBACK',
      message: `[wait-pr-checks] FEEDBACK: PR #${prLabel} received review feedback (${fb.reason})${urlSuffix}`,
    };
  }

  const checksRaw = checksInput.rawStdout.trim();
  const checksErr = checksInput.rawStderr;
  if (checksInput.rc !== 0 && checksInput.rc !== 8 && !checksRaw) {
    if (/no checks reported/i.test(checksErr)) {
      return { kind: 'empty' };
    }
    const firstErr = checksErr.split(/\r?\n/)[0] || `exit ${checksInput.rc}`;
    return { kind: 'query_error', message: firstErr };
  }

  let items: unknown;
  try {
    items = checksRaw ? JSON.parse(checksRaw) : [];
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).replace(/[\r\n]+/g, ' ');
    return { kind: 'parse_error', message: msg };
  }
  if (!Array.isArray(items)) {
    return { kind: 'parse_error', message: 'expected JSON array' };
  }
  if (items.length === 0) {
    return { kind: 'empty' };
  }

  const validItems = items.filter(
    (entry): entry is PRCheckLikeItem => entry !== null && typeof entry === 'object',
  );
  if (validItems.length === 0) {
    return { kind: 'empty' };
  }

  const sorted = [...validItems].sort((a, b) => {
    const an = String(a.name ?? '');
    const bn = String(b.name ?? '');
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
  const failed: string[] = [];
  const pending: string[] = [];
  let passed = 0;

  for (const item of sorted) {
    const bucket = String(item.bucket ?? '').toLowerCase();
    if (bucket === 'fail' || bucket === 'cancel') {
      const name = String(item.name ?? '<unnamed>');
      const itemState = String(item.state ?? bucket);
      const link = item.link ? ` ${item.link}` : '';
      failed.push(`[wait-pr-checks] FAILED: ${name} (${itemState})${link}`);
    } else if (bucket === 'pass' || bucket === 'skipping') {
      passed += 1;
    } else {
      pending.push(String(item.name ?? '<unnamed>'));
    }
  }

  if (failed.length > 0) {
    return { kind: 'failed', lines: failed };
  }
  if (pending.length === 0) {
    return { kind: 'passed', count: sorted.length };
  }
  const signature = sorted.map((item) => `${item.name ?? ''}=${item.bucket ?? ''}`).join(';');
  const summary = `${passed}/${sorted.length} passed, ${pending.length} pending (${pending.join(', ')})`;
  return { kind: 'pending', signature, summary };
}

/** 评估 `wait-pr-merge.ts` 单轮 PR 状态并返回终态令牌或静默等待摘要。 */
export function evaluatePrMerge(
  doc: PRViewDoc,
  baseline: PRBaseline,
  cache: PRPollCache,
  isBehind: boolean,
  prLabel: string,
): PrMergeOutcome {
  const nextCache: PRPollCache = { ...cache };
  const state = String(doc.state ?? '');
  const closedAt = doc.closedAt
    ? String(doc.closedAt)
    : doc.mergedAt
      ? String(doc.mergedAt)
      : 'none';
  const mergeable = String(doc.mergeable ?? '');
  const mergeStateStatus = String(doc.mergeStateStatus ?? '');
  const baseRefName = String(doc.baseRefName ?? '');
  const headOid = String(doc.headRefOid ?? '');
  const reviewDecision = String(doc.reviewDecision ?? '');
  const urlSuffix = doc.url ? ` ${doc.url}` : '';

  const rollupSummary = classifyStatusCheckRollup(doc.statusCheckRollup, '[wait-pr-merge]');
  const fb = hasFeedbackChange(doc, baseline);

  if (state === 'MERGED') {
    return { kind: 'done', token: 'MERGED', detail: '', nextCache };
  }
  if (state === 'CLOSED') {
    return { kind: 'done', token: `CLOSED ${closedAt}`, detail: '', nextCache };
  }
  if (baseline.expectedBaseBranch && baseRefName && baseRefName !== baseline.expectedBaseBranch) {
    return {
      kind: 'done',
      token: `BASE_MISMATCH ${baseRefName}`,
      detail: `[wait-pr-merge] BASE_MISMATCH: expected ${baseline.expectedBaseBranch}, got ${baseRefName}${urlSuffix}`,
      nextCache,
    };
  }
  if (mergeable === 'CONFLICTING' || mergeStateStatus === 'DIRTY') {
    return {
      kind: 'done',
      token: 'CONFLICTING',
      detail: `[wait-pr-merge] CONFLICTING: PR #${prLabel} conflicts with ${baseRefName || 'base'}${urlSuffix}`,
      nextCache,
    };
  }
  if (doc.isDraft === true || mergeStateStatus === 'DRAFT') {
    return {
      kind: 'done',
      token: 'DRAFT',
      detail: `[wait-pr-merge] DRAFT: PR #${prLabel} is a draft${urlSuffix}`,
      nextCache,
    };
  }
  if (mergeStateStatus === 'BEHIND' || (mergeable !== 'UNKNOWN' && isBehind)) {
    return {
      kind: 'done',
      token: 'BEHIND',
      detail: `[wait-pr-merge] BEHIND: PR #${prLabel} is not synced with latest ${baseRefName || 'base'}${urlSuffix}`,
      nextCache,
    };
  }
  if (fb.changed) {
    return {
      kind: 'done',
      token: 'FEEDBACK',
      detail: `[wait-pr-merge] FEEDBACK: ${fb.reason}${urlSuffix}`,
      nextCache,
    };
  }
  if (
    rollupSummary.failed.length > 0 ||
    (mergeStateStatus === 'UNSTABLE' && rollupSummary.pending.length === 0)
  ) {
    const lines =
      rollupSummary.failed.length > 0
        ? rollupSummary.failed
        : [`[wait-pr-merge] FAILED: mergeStateStatus=UNSTABLE${urlSuffix}`];
    return {
      kind: 'done',
      token: 'CHECKS_FAILED',
      detail: lines.join('\n'),
      nextCache,
    };
  }

  const unexpectedBlocked =
    mergeStateStatus === 'BLOCKED' &&
    mergeable === 'MERGEABLE' &&
    rollupSummary.pending.length === 0 &&
    rollupSummary.failed.length === 0 &&
    (reviewDecision === '' || reviewDecision === 'APPROVED');
  const nextStreak = unexpectedBlocked ? (Number(cache.blockedStreak) || 0) + 1 : 0;
  nextCache.blockedStreak = nextStreak;

  if (nextStreak >= 2) {
    return {
      kind: 'done',
      token: 'BLOCKED',
      detail: `[wait-pr-merge] BLOCKED: PR #${prLabel} checks passed and no approval required, but mergeStateStatus=BLOCKED${urlSuffix}`,
      nextCache,
    };
  }

  const checksLabel =
    rollupSummary.total === 0
      ? 'NONE'
      : rollupSummary.pending.length > 0
        ? `${rollupSummary.passed}/${rollupSummary.total} (${rollupSummary.pending.length} pending)`
        : `${rollupSummary.passed}/${rollupSummary.total}`;
  const signature = `${state}|${mergeable}|${mergeStateStatus}|${reviewDecision}|${baseRefName}|${headOid}|${checksLabel}|${Object.keys(fb.currentFeedback).length}`;
  const summary = `state=${state || 'UNKNOWN'} mergeable=${mergeable || 'UNKNOWN'} mergeState=${mergeStateStatus || 'UNKNOWN'} review=${reviewDecision || 'NONE'} checks=${checksLabel}`;
  return { kind: 'waiting', signature, summary, nextCache };
}
