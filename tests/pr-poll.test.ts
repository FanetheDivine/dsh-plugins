// PR 轮询纯逻辑单元测试：覆盖 9 类终态优先级、bot 与空 APPROVED 过滤、正文编辑检测、rollup 分类与 BLOCKED 防误报。
import { describe, expect, it } from 'vitest';

import {
  buildFeedbackMap,
  classifyStatusCheckRollup,
  computeIsBehindFallback,
  createPRBaseline,
  createPRPollCache,
  evaluatePrChecks,
  evaluatePrMerge,
  hasFeedbackChange,
  isBotAuthor,
  isEmptyApproval,
  type PRViewDoc,
} from '../.specify/scripts/pr-poll-lib.ts';

/** 构造一份干净、可合并的默认 PR 视图对象。 */
function makePrDoc(overrides: Partial<PRViewDoc> = {}): PRViewDoc {
  return {
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    baseRefName: 'main',
    baseRefOid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    headRefName: 'feat/044-demo',
    headRefOid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    reviewDecision: '',
    reviews: [],
    comments: [],
    statusCheckRollup: [],
    url: 'https://github.com/example/repo/pull/42',
    ...overrides,
  };
}

describe('bot 与空 APPROVED 过滤', () => {
  it('识别 is_bot 与 [bot] 后缀大小写变体，保留人工账号', () => {
    expect(isBotAuthor({ author: { is_bot: true, login: 'helper' } })).toBe(true);
    expect(isBotAuthor({ author: { login: 'dependabot[bot]' } })).toBe(true);
    expect(isBotAuthor({ author: { login: 'GitHub-Actions[BOT]' } })).toBe(true);
    expect(isBotAuthor({ author: { login: 'alice' } })).toBe(false);
    expect(isBotAuthor({ author: null })).toBe(false);
    expect(isBotAuthor(undefined)).toBe(false);
  });

  it('仅把无正文的 APPROVED 判定为空审批', () => {
    expect(isEmptyApproval({ state: 'APPROVED', body: '   \n\t ' })).toBe(true);
    expect(isEmptyApproval({ state: 'approved', body: '' })).toBe(true);
    expect(isEmptyApproval({ state: 'APPROVED', body: 'LGTM, please rename foo' })).toBe(false);
    expect(isEmptyApproval({ state: 'CHANGES_REQUESTED', body: '' })).toBe(false);
  });

  it('buildFeedbackMap 过滤 bot 与空审批并支持缺失 id 时的回退键', () => {
    const map = buildFeedbackMap({
      reviews: [
        { id: 'r1', state: 'APPROVED', body: '', author: { login: 'reviewer' } },
        { id: 'r2', state: 'COMMENTED', body: 'bot note', author: { login: 'ci[bot]' } },
        { id: 'r3', state: 'COMMENTED', body: 'nit', author: { login: 'bob' } },
        { state: 'CHANGES_REQUESTED', body: 'fix', submittedAt: 't1', author: { login: 'carol' } },
      ],
      comments: [
        { id: 'c1', body: 'auto', author: { is_bot: true, login: 'bot' } },
        { id: 'c2', body: 'please update', author: { login: 'owner' } },
      ],
    });
    expect(Object.keys(map)).toEqual(['review:r3', 'review:3:carol:t1', 'comment:c2']);
    expect(map['review:r3']).toBe('COMMENTED|nit');
    expect(map['comment:c2']).toBe('COMMENT|please update');
  });
});

describe('基线与反馈变更检测', () => {
  it('启动时已为 CHANGES_REQUESTED 且无新增/编辑评论时不误报 FEEDBACK', () => {
    const initial = makePrDoc({
      reviewDecision: 'CHANGES_REQUESTED',
      reviews: [{ id: 'r1', state: 'CHANGES_REQUESTED', body: 'fix A', author: { login: 'bob' } }],
    });
    const baseline = createPRBaseline(initial, 'main');
    expect(hasFeedbackChange(initial, baseline).changed).toBe(false);

    const withBotComment = makePrDoc({
      ...initial,
      comments: [{ id: 'cb', body: 'ci passed', author: { login: 'codecov[bot]' } }],
    });
    expect(hasFeedbackChange(withBotComment, baseline).changed).toBe(false);

    const withEmptyApprove = makePrDoc({
      ...initial,
      reviews: [
        ...(initial.reviews ?? []),
        { id: 'r2', state: 'APPROVED', body: '', author: { login: 'carol' } },
      ],
    });
    expect(hasFeedbackChange(withEmptyApprove, baseline).changed).toBe(false);
  });

  it('检测新转 CHANGES_REQUESTED、新增人工评论及已有人工评论正文编辑', () => {
    const initial = makePrDoc({
      comments: [{ id: 'c1', body: 'initial', author: { login: 'owner' } }],
    });
    const baseline = createPRBaseline(initial, 'main');

    const edited = makePrDoc({
      comments: [{ id: 'c1', body: 'edited body', author: { login: 'owner' } }],
    });
    expect(hasFeedbackChange(edited, baseline).changed).toBe(true);

    const requested = makePrDoc({
      ...initial,
      reviewDecision: 'CHANGES_REQUESTED',
    });
    const res = hasFeedbackChange(requested, baseline);
    expect(res.changed).toBe(true);
    expect(res.reason).toBe('reviewDecision=CHANGES_REQUESTED');
  });

  it('computeIsBehindFallback 在 baseRefOid 前进而 headRefOid 不变时返回 true', () => {
    const initial = makePrDoc();
    const baseline = createPRBaseline(initial);
    expect(computeIsBehindFallback(initial, baseline)).toBe(false);
    expect(
      computeIsBehindFallback(
        makePrDoc({ baseRefOid: 'cccccccccccccccccccccccccccccccccccccccc' }),
        baseline,
      ),
    ).toBe(true);
    expect(
      computeIsBehindFallback(
        makePrDoc({
          baseRefOid: 'cccccccccccccccccccccccccccccccccccccccc',
          headRefOid: 'dddddddddddddddddddddddddddddddddddddddd',
        }),
        baseline,
      ),
    ).toBe(false);
  });
});

describe('statusCheckRollup 分类', () => {
  it('同时支持 CheckRun、StatusContext 与 bucket 字段', () => {
    const summary = classifyStatusCheckRollup([
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'lint', status: 'IN_PROGRESS', conclusion: '' },
      {
        __typename: 'CheckRun',
        name: 'test',
        status: 'COMPLETED',
        conclusion: 'FAILURE',
        detailsUrl: 'https://example.com/1',
      },
      { context: 'deploy/preview', state: 'SUCCESS' },
      { context: 'cla', state: 'PENDING' },
      { context: 'policy', state: 'ERROR', targetUrl: 'https://example.com/2' },
      { name: 'skip-job', bucket: 'skipping' },
    ]);
    expect(summary.passed).toBe(3);
    expect(summary.pending).toEqual(['lint', 'cla']);
    expect(summary.failed).toHaveLength(2);
    expect(summary.failed[0]).toContain('test (FAILURE) https://example.com/1');
    expect(summary.failed[1]).toContain('policy (ERROR) https://example.com/2');
  });
});

describe('evaluatePrChecks 优先级与检查解析', () => {
  const emptyChecks = { rc: 1, rawStdout: '', rawStderr: 'no checks reported on the branch' };

  it('存在冲突且尚无 CI 检查时立即返回 CONFLICTING 而非 empty', () => {
    const doc = makePrDoc({ mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' });
    const res = evaluatePrChecks(doc, createPRBaseline(doc, 'main'), false, '42', emptyChecks);
    expect(res.kind).toBe('exception');
    if (res.kind === 'exception') {
      expect(res.token).toBe('CONFLICTING');
      expect(res.message).toContain('[wait-pr-checks] CONFLICTING:');
    }
  });

  it('严格遵守 MERGED > CLOSED > BASE_MISMATCH > CONFLICTING > DRAFT > BEHIND > FEEDBACK 优先级', () => {
    const base = createPRBaseline(makePrDoc(), 'main');
    const merged = evaluatePrChecks(
      makePrDoc({ state: 'MERGED', mergeable: 'CONFLICTING', isDraft: true }),
      base,
      true,
      '42',
      emptyChecks,
    );
    expect(merged.kind).toBe('merged');

    const closed = evaluatePrChecks(
      makePrDoc({ state: 'CLOSED', closedAt: '2026-12-28T00:00:00Z', mergeable: 'CONFLICTING' }),
      base,
      true,
      '42',
      emptyChecks,
    );
    expect(closed.kind === 'exception' && closed.token).toBe('CLOSED');

    const mismatch = evaluatePrChecks(
      makePrDoc({ baseRefName: 'dev', mergeable: 'CONFLICTING' }),
      base,
      true,
      '42',
      emptyChecks,
    );
    expect(mismatch.kind === 'exception' && mismatch.token).toBe('BASE_MISMATCH');

    const draft = evaluatePrChecks(
      makePrDoc({ isDraft: true, mergeStateStatus: 'BEHIND' }),
      base,
      true,
      '42',
      emptyChecks,
    );
    expect(draft.kind === 'exception' && draft.token).toBe('DRAFT');

    const behind = evaluatePrChecks(
      makePrDoc({ mergeStateStatus: 'BEHIND' }),
      base,
      false,
      '42',
      emptyChecks,
    );
    expect(behind.kind === 'exception' && behind.token).toBe('BEHIND');
  });

  it('解析 pending、passed、failed 与非法 JSON 响应', () => {
    const doc = makePrDoc();
    const base = createPRBaseline(doc, 'main');

    const pending = evaluatePrChecks(doc, base, false, '42', {
      rc: 8,
      rawStdout: JSON.stringify([
        { name: 'b-test', bucket: 'pending', state: 'IN_PROGRESS' },
        { name: 'a-lint', bucket: 'pass', state: 'SUCCESS' },
      ]),
      rawStderr: '',
    });
    expect(pending.kind).toBe('pending');
    if (pending.kind === 'pending') {
      expect(pending.signature).toBe('a-lint=pass;b-test=pending');
      expect(pending.summary).toBe('1/2 passed, 1 pending (b-test)');
    }

    const passed = evaluatePrChecks(doc, base, false, '42', {
      rc: 0,
      rawStdout: JSON.stringify([
        { name: 'lint', bucket: 'pass' },
        { name: 'opt', bucket: 'skipping' },
      ]),
      rawStderr: '',
    });
    expect(passed).toEqual({ kind: 'passed', count: 2 });

    const failed = evaluatePrChecks(doc, base, false, '42', {
      rc: 1,
      rawStdout: JSON.stringify([
        { name: 'ci', bucket: 'fail', state: 'FAILURE', link: 'https://example.com/ci' },
      ]),
      rawStderr: '',
    });
    expect(failed.kind).toBe('failed');

    const badJson = evaluatePrChecks(doc, base, false, '42', {
      rc: 0,
      rawStdout: '{broken',
      rawStderr: '',
    });
    expect(badJson.kind).toBe('parse_error');

    const nonArrayJson = evaluatePrChecks(doc, base, false, '42', {
      rc: 0,
      rawStdout: '{"unexpected": true}',
      rawStderr: '',
    });
    expect(nonArrayJson.kind).toBe('parse_error');

    const queryErr = evaluatePrChecks(doc, base, false, '42', {
      rc: 2,
      rawStdout: '',
      rawStderr: 'GraphQL rate limit exceeded\ndetails',
    });
    expect(queryErr).toEqual({ kind: 'query_error', message: 'GraphQL rate limit exceeded' });

    const cleanEmpty = evaluatePrChecks(doc, base, false, '42', emptyChecks);
    expect(cleanEmpty.kind).toBe('empty');

    const unknownBehind = evaluatePrChecks(
      makePrDoc({ mergeable: 'UNKNOWN' }),
      base,
      true,
      '42',
      emptyChecks,
    );
    expect(unknownBehind.kind).toBe('empty');

    const feedback = evaluatePrChecks(
      makePrDoc({
        comments: [{ id: 'c1', author: { login: 'alice' }, body: '请修改这里', createdAt: 't1' }],
      }),
      base,
      false,
      '42',
      emptyChecks,
    );
    expect(feedback.kind === 'exception' && feedback.token).toBe('FEEDBACK');
  });

  it('classifyStatusCheckRollup 过滤非法条目并识别 bucket fail/cancel', () => {
    const res = classifyStatusCheckRollup([
      null,
      'bad',
      { name: 'lint', bucket: 'fail' },
      { name: 'deploy', bucket: 'cancel' },
    ]);
    expect(res.failed).toEqual([
      '[wait-pr-merge] FAILED: lint (fail)',
      '[wait-pr-merge] FAILED: deploy (cancel)',
    ]);
    expect(res.pending).toEqual([]);
  });
});

describe('evaluatePrMerge 全量终态与 BLOCKED 防误报', () => {
  it('覆盖 MERGED、CLOSED 回退、BASE_MISMATCH、CONFLICTING、DRAFT、BEHIND、FEEDBACK、CHECKS_FAILED 与 UNSTABLE', () => {
    const base = createPRBaseline(makePrDoc(), 'main');
    const cache = createPRPollCache();

    const merged = evaluatePrMerge(
      makePrDoc({ state: 'MERGED', mergedAt: '2026-12-29T01:02:03Z' }),
      base,
      cache,
      false,
      '42',
    );
    expect(merged.kind === 'done' && merged.token).toBe('MERGED');

    const closedNoTs = evaluatePrMerge(makePrDoc({ state: 'CLOSED' }), base, cache, false, '42');
    expect(closedNoTs.kind === 'done' && closedNoTs.token).toBe('CLOSED none');

    const baseMismatch = evaluatePrMerge(
      makePrDoc({ baseRefName: 'release', mergeable: 'CONFLICTING' }),
      base,
      cache,
      false,
      '42',
    );
    expect(baseMismatch.kind === 'done' && baseMismatch.token).toBe('BASE_MISMATCH release');

    const conflicting = evaluatePrMerge(
      makePrDoc({ mergeable: 'CONFLICTING', isDraft: true }),
      base,
      cache,
      false,
      '42',
    );
    expect(conflicting.kind === 'done' && conflicting.token).toBe('CONFLICTING');

    const draft = evaluatePrMerge(
      makePrDoc({ isDraft: true, mergeStateStatus: 'BEHIND' }),
      base,
      cache,
      false,
      '42',
    );
    expect(draft.kind === 'done' && draft.token).toBe('DRAFT');

    const behind = evaluatePrMerge(
      makePrDoc({ mergeStateStatus: 'BEHIND' }),
      base,
      cache,
      false,
      '42',
    );
    expect(behind.kind === 'done' && behind.token).toBe('BEHIND');

    const feedback = evaluatePrMerge(
      makePrDoc({
        comments: [{ id: 'c2', author: { login: 'bob' }, body: '建议拆分', createdAt: 't2' }],
      }),
      base,
      cache,
      false,
      '42',
    );
    expect(feedback.kind === 'done' && feedback.token).toBe('FEEDBACK');

    const unstable = evaluatePrMerge(
      makePrDoc({ mergeStateStatus: 'UNSTABLE' }),
      base,
      cache,
      false,
      '42',
    );
    expect(unstable.kind === 'done' && unstable.token).toBe('CHECKS_FAILED');
  });

  it('BLOCKED 仅在连续 2 轮无审批需求且无 pending 检查时触发，中断后重置计数', () => {
    const base = createPRBaseline(makePrDoc(), 'main');
    const initCache = createPRPollCache();

    const reviewRequired = evaluatePrMerge(
      makePrDoc({ mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED' }),
      base,
      initCache,
      false,
      '42',
    );
    expect(reviewRequired.kind).toBe('waiting');
    expect(reviewRequired.nextCache.blockedStreak).toBe(0);

    const pendingChecks = evaluatePrMerge(
      makePrDoc({
        mergeStateStatus: 'BLOCKED',
        statusCheckRollup: [{ __typename: 'CheckRun', name: 'ci', status: 'IN_PROGRESS' }],
      }),
      base,
      initCache,
      false,
      '42',
    );
    expect(pendingChecks.kind).toBe('waiting');
    expect(pendingChecks.nextCache.blockedStreak).toBe(0);

    const blockedDoc = makePrDoc({ mergeStateStatus: 'BLOCKED', reviewDecision: 'APPROVED' });
    const round1 = evaluatePrMerge(blockedDoc, base, initCache, false, '42');
    expect(round1.kind).toBe('waiting');
    expect(round1.nextCache.blockedStreak).toBe(1);

    // 期间切回 CLEAN 重置 blockedStreak
    const interrupted = evaluatePrMerge(
      makePrDoc({ mergeStateStatus: 'CLEAN' }),
      base,
      round1.nextCache,
      false,
      '42',
    );
    expect(interrupted.kind).toBe('waiting');
    expect(interrupted.nextCache.blockedStreak).toBe(0);

    const round1Again = evaluatePrMerge(blockedDoc, base, interrupted.nextCache, false, '42');
    expect(round1Again.kind).toBe('waiting');
    expect(round1Again.nextCache.blockedStreak).toBe(1);

    const round2 = evaluatePrMerge(blockedDoc, base, round1Again.nextCache, false, '42');
    expect(round2.kind).toBe('done');
    if (round2.kind === 'done') {
      expect(round2.token).toBe('BLOCKED');
      expect(round2.detail).toContain('[wait-pr-merge] BLOCKED:');
    }
  });
});
