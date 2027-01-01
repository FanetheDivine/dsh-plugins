// Spec 编号解析与同号匹配纯逻辑库。关键导出：featureNumberFromBranch、sanitizeSlug、parseRemoteBranches、specBranchesWithNumber、findMaxSpecNumber、selectClaimOwner、findSpecNumberConflicts。

/** 提取分支末段路径的 3 位及以上数字编号前缀，无编号时返回空字符串。 */
export function featureNumberFromBranch(branch: string): string {
  const base = branch.slice(branch.lastIndexOf('/') + 1);
  const match = /^([0-9]{3,})-/.exec(base);
  return match?.[1] ?? '';
}

/** 将短名称清洗为小写 kebab-case slug。 */
export function sanitizeSlug(shortName: string): string {
  return shortName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 解析 `git ls-remote --heads` 输出，返回去除 `refs/heads/` 前缀的分支名列表。 */
export function parseRemoteBranches(lsRemoteOutput: string): string[] {
  const branches: string[] = [];
  for (const raw of lsRemoteOutput.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const tabIdx = line.indexOf('\t');
    const ref = tabIdx >= 0 ? line.slice(tabIdx + 1) : line;
    branches.push(ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref);
  }
  return branches;
}

/** 筛选末段路径以 `<number>-` 开头的分支名。 */
export function specBranchesWithNumber(branches: readonly string[], number: string): string[] {
  const prefix = `${number}-`;
  return branches.filter((branch) => branch.slice(branch.lastIndexOf('/') + 1).startsWith(prefix));
}

/** 在目录或分支名集合中找出最大 spec 数字编号。 */
export function findMaxSpecNumber(entries: readonly string[]): number {
  let max = 0;
  for (const entry of entries) {
    const numStr = featureNumberFromBranch(entry);
    if (!numStr) continue;
    const parsed = Number.parseInt(numStr, 10);
    if (parsed > max) max = parsed;
  }
  return max;
}

/** 按 ASCII 字典序选出同号分支的唯一占号者，确保并发占号双方达成一致。 */
export function selectClaimOwner(sameNumberBranches: readonly string[]): string {
  if (sameNumberBranches.length === 0) return '';
  const sorted = [...sameNumberBranches].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted[0] ?? '';
}

/** 收集远程分支与基线 `specs/` 目录中与当前分支同号的冲突项。 */
export function findSpecNumberConflicts(
  branch: string,
  number: string,
  remoteBranches: readonly string[],
  baseSpecPaths: readonly string[],
): string[] {
  const conflicts: string[] = [];
  const branchTail = branch.slice(branch.lastIndexOf('/') + 1);
  for (const remote of specBranchesWithNumber(remoteBranches, number)) {
    if (remote && remote !== branch) {
      conflicts.push(remote);
    }
  }
  const prefix = `${number}-`;
  for (const specPath of baseSpecPaths) {
    if (!specPath) continue;
    const specName = specPath.startsWith('specs/') ? specPath.slice('specs/'.length) : specPath;
    if (specName.startsWith(prefix) && specName !== branchTail) {
      conflicts.push(specPath);
    }
  }
  return conflicts;
}
