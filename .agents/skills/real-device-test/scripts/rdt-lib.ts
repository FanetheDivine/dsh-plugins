// 真机测试公共纯逻辑与状态文件库。关键导出：toSlashPath、normalizePathForCompare、resolveRealPathWithAncestors、pathsOverlap、assertValidProfileName、assertIsolationInvariants、assertCleanableRunRoot、resolveLockedDshVersion、resolveWorkspacePackage、parseGuiLog、shouldReuseRunningGui、formatProfileName、resolveStateTarget、resolveStateFilePath、readRdtState、writeRdtState、runHostCmd、resolveIsolatedDshEntry。
import { type SpawnSyncOptionsWithStringEncoding, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

/** 单轮隔离真机测试持久化状态结构（落盘在 <RDT_RUN_ROOT>/rdt-state.json）。 */
export interface RealDeviceTestState {
  version: 1;
  profile: string;
  runRoot: string;
  dshHome: string;
  hostCache: string;
  dshPkg: string;
  dshVersion: string;
  profileDir: string;
  repo: string;
  pkgDir: string;
  pkgShort: string;
  primaryRepo: string;
  workspace: string;
  plugin: string;
  extraPlugins?: string[];
  extraEnv?: Record<string, string>;
  mockProviderSrc?: string;
  mockDirectiveSrc?: string;
  guiPid?: number;
  guiPort?: number;
  guiToken?: string;
  guiUrl?: string;
}

/** 隔离校验参数。 */
export interface IsolationCheckParams {
  dshHome: string;
  repo: string;
  workspace: string;
  hostCache?: string;
  primaryRepo?: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

/** 安全清理校验参数。 */
export interface CleanableCheckParams {
  runRoot: string;
  dshHome: string;
  hostCache?: string;
  tmpDir?: string;
  repo?: string;
  primaryRepo?: string;
  cwd?: string;
  gitTop?: string;
  gitCommon?: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

/** 运行中隔离 GUI 复用判定参数。 */
export interface GuiReuseCheckParams {
  restart: boolean;
  requestedPort: number;
  existingPid?: number | undefined;
  stateGuiPort?: number | undefined;
  stateGuiUrl?: string | undefined;
  alive: boolean;
  reachable: boolean;
}

/** 外部命令执行结果。 */
export interface HostCmdResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** 状态文件定位参数。 */
export interface StateLookupOptions {
  state?: string | undefined;
  profile?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  tmpDir?: string | undefined;
}

/** 解析出的 monorepo 插件包信息。 */
export interface ResolvedWorkspacePackage {
  readonly pkgDir: string;
  readonly pkgShort: string;
  readonly pkgName: string;
  readonly manifest: Record<string, unknown>;
}

/** 将路径中的反斜杠统一转为正斜杠，用于 CLI 输出与日志展示。 */
export function toSlashPath(target: string): string {
  return target.replace(/\\/g, '/');
}

/** 按指定平台规则规范化路径用于重叠比较（纯字符串计算，不访问真实文件系统）。 */
export function normalizePathForCompare(
  target: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const normalized = pathImpl.resolve(target).replace(/\\+/g, '/').replace(/\/+$/, '');
  const safe = normalized || '/';
  return platform === 'win32' ? safe.toLowerCase() : safe;
}

/** 向上寻找最近存在的祖先目录并解析符号链接/Junction，再拼接尚未创建的子路径，防范符号链接绕过隔离校验。 */
export function resolveRealPathWithAncestors(target: string): string {
  let current = path.resolve(target);
  const tail: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    tail.unshift(path.basename(current));
    current = parent;
  }
  let realBase = current;
  try {
    realBase = realpathSync.native(current);
  } catch {
    realBase = current;
  }
  return tail.length > 0 ? path.join(realBase, ...tail) : realBase;
}

/** 判断两个已规范化目录路径是否存在相等或父子包含关系（含 POSIX 根路径 '/' 特判）。 */
export function pathsOverlap(a: string, b: string): boolean {
  const aPrefix = a === '/' ? '/' : `${a}/`;
  const bPrefix = b === '/' ? '/' : `${b}/`;
  return a === b || a.startsWith(bPrefix) || b.startsWith(aPrefix);
}

/** 校验 profile 名称合法性，拦截路径穿越、分隔符与非法包名字符。 */
export function assertValidProfileName(profile: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(profile) || profile.includes('..')) {
    throw new Error(
      `错误：非法 profile 名 (${profile})，只允许字母、数字、点、下划线与连字符且不得包含 '..'`,
    );
  }
}

/** 校验真机测试四重隔离不变量，违背时抛出明确错误。 */
export function assertIsolationInvariants(params: IsolationCheckParams): void {
  const platform = params.platform ?? process.platform;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const home = params.homeDir ?? homedir();
  const userDsh = normalizePathForCompare(pathImpl.join(home, '.dsh'), platform);
  const isoHome = normalizePathForCompare(params.dshHome, platform);
  const repoNorm = normalizePathForCompare(params.repo, platform);
  const wsNorm = normalizePathForCompare(params.workspace, platform);
  const hostCacheNorm = params.hostCache ? normalizePathForCompare(params.hostCache, platform) : '';
  const primaryNorm = params.primaryRepo
    ? normalizePathForCompare(params.primaryRepo, platform)
    : '';
  const repoRoots = primaryNorm && primaryNorm !== repoNorm ? [repoNorm, primaryNorm] : [repoNorm];

  if (pathsOverlap(isoHome, userDsh)) {
    throw new Error(`隔离校验失败：DSH_HOME (${isoHome}) 不得与用户目录 (${userDsh}) 重叠`);
  }
  if (hostCacheNorm && pathsOverlap(hostCacheNorm, userDsh)) {
    throw new Error(
      `隔离校验失败：宿主缓存目录 (${hostCacheNorm}) 不得与用户目录 (${userDsh}) 重叠`,
    );
  }
  for (const root of repoRoots) {
    if (pathsOverlap(wsNorm, root)) {
      throw new Error(`隔离校验失败：测试工作区 (${wsNorm}) 严禁与项目仓库 (${root}) 重叠`);
    }
    if (pathsOverlap(isoHome, root)) {
      throw new Error(`隔离校验失败：DSH_HOME (${isoHome}) 严禁与项目仓库 (${root}) 重叠`);
    }
    if (hostCacheNorm && pathsOverlap(hostCacheNorm, root)) {
      throw new Error(
        `隔离校验失败：宿主缓存目录 (${hostCacheNorm}) 严禁与项目仓库 (${root}) 重叠`,
      );
    }
  }
}

/** 校验待删除的隔离运行根目录满足全部安全不变量，防止误删根目录、主目录、临时目录、宿主缓存、~/.dsh 或仓库。 */
export function assertCleanableRunRoot(params: CleanableCheckParams): void {
  const platform = params.platform ?? process.platform;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const home = params.homeDir ?? homedir();
  const sysTmp = params.tmpDir ?? tmpdir();

  const resolvedRunRoot = pathImpl.resolve(params.runRoot);
  if (pathImpl.parse(resolvedRunRoot).root === resolvedRunRoot) {
    throw new Error(`错误：gui-down.ts --clean 拒绝删除根目录 (${resolvedRunRoot})`);
  }

  const runRoot = normalizePathForCompare(resolvedRunRoot, platform);
  const runRootPrefix = runRoot === '/' ? '/' : `${runRoot}/`;
  const isoHome = normalizePathForCompare(params.dshHome, platform);
  const homeNorm = normalizePathForCompare(home, platform);
  const tmpNorm = normalizePathForCompare(sysTmp, platform);
  const userDsh = normalizePathForCompare(pathImpl.join(home, '.dsh'), platform);

  if (runRoot === homeNorm) {
    throw new Error(`错误：gui-down.ts --clean 拒绝删除用户主目录 (${homeNorm})`);
  }
  if (runRoot === tmpNorm || tmpNorm.startsWith(runRootPrefix)) {
    throw new Error(`错误：gui-down.ts --clean 拒绝删除系统临时目录 (${tmpNorm})`);
  }
  if (pathsOverlap(runRoot, userDsh)) {
    throw new Error(`错误：gui-down.ts --clean 拒绝删除用户 DSH 目录 (${userDsh})`);
  }
  if (params.hostCache) {
    const hostCacheNorm = normalizePathForCompare(params.hostCache, platform);
    if (pathsOverlap(runRoot, hostCacheNorm)) {
      throw new Error(
        `错误：gui-down.ts --clean 拒绝删除与宿主缓存重叠的路径 (${runRoot} vs ${hostCacheNorm})`,
      );
    }
  }
  if (isoHome !== runRoot && !isoHome.startsWith(runRootPrefix)) {
    throw new Error(`错误：runRoot (${runRoot}) 不包含 DSH_HOME (${isoHome})，拒绝删除`);
  }

  const protectedPaths: string[] = [];
  if (params.repo) protectedPaths.push(normalizePathForCompare(params.repo, platform));
  if (params.primaryRepo) {
    protectedPaths.push(normalizePathForCompare(params.primaryRepo, platform));
  }
  if (params.cwd) protectedPaths.push(normalizePathForCompare(params.cwd, platform));
  if (params.gitTop) protectedPaths.push(normalizePathForCompare(params.gitTop, platform));
  if (params.gitCommon) {
    const resolvedGitCommon = params.cwd
      ? pathImpl.resolve(params.cwd, params.gitCommon)
      : pathImpl.resolve(params.gitCommon);
    protectedPaths.push(normalizePathForCompare(pathImpl.dirname(resolvedGitCommon), platform));
  }
  for (const target of protectedPaths) {
    if (pathsOverlap(runRoot, target)) {
      throw new Error(
        `错误：gui-down.ts --clean 拒绝删除与仓库或当前目录重叠的路径 (${runRoot} vs ${target})`,
      );
    }
  }
}

/** 读取根目录 pnpm-workspace.yaml 的默认 catalog 映射表。 */
export function readWorkspaceCatalog(repoRoot: string): Record<string, string> {
  const wsPath = path.join(repoRoot, 'pnpm-workspace.yaml');
  if (!existsSync(wsPath)) return {};
  const parsed = parseYaml(readFileSync(wsPath, 'utf8')) as {
    catalog?: Record<string, unknown>;
  } | null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed?.catalog ?? {})) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

/** 从 package.json（结合可选 workspace catalog）解析唯一且精确锁定的 @deepseek-ai/dsh-* 版本号。 */
export function resolveLockedDshVersion(
  manifest: Record<string, unknown>,
  catalog?: Readonly<Record<string, string>>,
): string {
  const versions = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const bag = manifest[field];
    if (!bag || typeof bag !== 'object') continue;
    for (const [name, rawVer] of Object.entries(bag as Record<string, unknown>)) {
      if (!name.startsWith('@deepseek-ai/dsh-')) continue;
      const verStr = String(rawVer);
      const resolved = verStr === 'catalog:' ? (catalog?.[name] ?? verStr) : verStr;
      versions.add(resolved);
    }
  }
  if (versions.size !== 1) {
    throw new Error(`package.json 中 @deepseek-ai/dsh-* 版本不唯一：${[...versions].join(', ')}`);
  }
  const [ver] = [...versions];
  if (!ver || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(ver)) {
    throw new Error(`@deepseek-ai/dsh-* 必须锁定确切版本，当前为：${String(ver)}`);
  }
  return ver;
}

/** 按短目录名、包名或路径解析 monorepo 下的目标插件包。 */
export function resolveWorkspacePackage(
  repoRoot: string,
  selector: string,
): ResolvedWorkspacePackage {
  const directDir = path.join(repoRoot, 'packages', selector);
  const candidates: string[] = [];
  if (existsSync(path.join(directDir, 'package.json'))) {
    candidates.push(directDir);
  } else if (existsSync(path.join(path.resolve(selector), 'package.json'))) {
    candidates.push(path.resolve(selector));
  } else {
    const packagesDir = path.join(repoRoot, 'packages');
    if (existsSync(packagesDir)) {
      for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(packagesDir, entry.name);
        const pkgPath = path.join(dir, 'package.json');
        if (!existsSync(pkgPath)) continue;
        try {
          const doc = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown };
          if (doc.name === selector) candidates.push(dir);
        } catch {
          // ignore
        }
      }
    }
  }
  const matched = candidates[0];
  if (!matched) {
    throw new Error(`错误：在 ${repoRoot}/packages 下未找到目标插件包 (${selector})`);
  }
  const pkgDir = resolveRealPathWithAncestors(matched);
  const manifest = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const pkgName = typeof manifest.name === 'string' ? manifest.name : '';
  if (!pkgName) {
    throw new Error(`错误：${pkgDir}/package.json 缺少 name 字段`);
  }
  return {
    pkgDir,
    pkgShort: path.basename(pkgDir),
    pkgName,
    manifest,
  };
}

/** 从 GUI 启动日志中剥离 ANSI 转义序列并提取本地回环 URL、端口与访问 token。 */
export function parseGuiLog(rawLog: string): { url: string; port: string; token: string } {
  const ansiRegex = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, 'g');
  const clean = rawLog.replace(ansiRegex, '').replace(/\r/g, '');
  const urlMatch = /http:\/\/127\.0\.0\.1:(\d+)[^\s"'<>]*/.exec(clean);
  const tokenMatch = /token=([A-Za-z0-9_-]+)/.exec(urlMatch ? urlMatch[0] : clean);
  return {
    url: urlMatch?.[0] ?? '',
    port: urlMatch?.[1] ?? '',
    token: tokenMatch?.[1] ?? '',
  };
}

/** 判断是否应直接复用同状态文件下已在运行的隔离 GUI。 */
export function shouldReuseRunningGui(params: GuiReuseCheckParams): boolean {
  if (params.restart) return false;
  if (
    params.existingPid === undefined ||
    !Number.isInteger(params.existingPid) ||
    params.existingPid <= 0
  ) {
    return false;
  }
  if (
    params.stateGuiPort === undefined ||
    !Number.isInteger(params.stateGuiPort) ||
    params.stateGuiPort <= 0
  ) {
    return false;
  }
  if (!params.stateGuiUrl?.trim()) return false;
  if (params.requestedPort !== 0 && params.requestedPort !== params.stateGuiPort) return false;
  return params.alive && params.reachable;
}

/** 生成带随机后缀的并发安全默认 profile 名（UTC 时间戳 + 4 位随机十六进制）。 */
export function formatProfileName(now: Date, randomHex: string): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `rdt-${stamp}-${randomHex}`;
}

/** 解析状态 JSON 文件路径：支持 `--state` 与 `--profile`（互斥），均未传入时回退 `RDT_STATE_FILE`。 */
export function resolveStateTarget(options: StateLookupOptions): string {
  if (options.state !== undefined && options.profile !== undefined) {
    throw new Error('错误：--state 与 --profile 不能同时指定');
  }
  const stateRaw = options.state?.trim() ?? '';
  if (stateRaw) {
    return path.resolve(stateRaw);
  }
  const profileRaw = options.profile?.trim() ?? '';
  if (profileRaw) {
    assertValidProfileName(profileRaw);
    const tmpRoot = resolveRealPathWithAncestors(options.tmpDir ?? tmpdir());
    return path.join(tmpRoot, 'dsh-rdt-runs', profileRaw, 'rdt-state.json');
  }
  const env = options.env ?? process.env;
  const envState = env.RDT_STATE_FILE?.trim() ?? '';
  if (envState) {
    return path.resolve(envState);
  }
  throw new Error(
    '错误：必须通过 --profile <名称>、--state <路径> 或环境变量 RDT_STATE_FILE 指定真机测试状态文件（由 setup-env.ts 生成）',
  );
}

/** 解析状态 JSON 文件路径：优先取 `--state` 参数，其次取 `RDT_STATE_FILE` 环境变量。 */
export function resolveStateFilePath(
  flagValue: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveStateTarget({ state: flagValue, env });
}

/** 读取并校验真机测试状态 JSON 文件。 */
export function readRdtState(stateFile: string): RealDeviceTestState {
  const displayStateFile = toSlashPath(stateFile);
  if (!existsSync(stateFile)) {
    throw new Error(
      `错误：状态文件不存在 (${displayStateFile})，请先运行 node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <包名>`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`错误：状态文件不是合法 JSON (${displayStateFile})：${msg}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`错误：状态文件内容无效 (${displayStateFile})`);
  }
  const doc = parsed as Record<string, unknown>;
  if (doc.version !== 1) {
    throw new Error(`错误：不支持的状态文件版本 (${String(doc.version)})`);
  }
  const requiredStrings = [
    'profile',
    'runRoot',
    'dshHome',
    'hostCache',
    'dshPkg',
    'dshVersion',
    'profileDir',
    'repo',
    'workspace',
    'plugin',
  ] as const;
  for (const field of requiredStrings) {
    if (typeof doc[field] !== 'string' || !doc[field].trim()) {
      throw new Error(`错误：状态文件缺少有效字段 ${field} (${displayStateFile})`);
    }
  }
  if (typeof doc.primaryRepo !== 'string') {
    throw new Error(`错误：状态文件字段 primaryRepo 必须为字符串 (${displayStateFile})`);
  }
  assertValidProfileName(doc.profile as string);

  const pkgDir =
    typeof doc.pkgDir === 'string' && doc.pkgDir.trim() ? doc.pkgDir : (doc.repo as string);
  const pkgShort =
    typeof doc.pkgShort === 'string' && doc.pkgShort.trim() ? doc.pkgShort : path.basename(pkgDir);

  const state: RealDeviceTestState = {
    version: 1,
    profile: doc.profile as string,
    runRoot: doc.runRoot as string,
    dshHome: doc.dshHome as string,
    hostCache: doc.hostCache as string,
    dshPkg: doc.dshPkg as string,
    dshVersion: doc.dshVersion as string,
    profileDir: doc.profileDir as string,
    repo: doc.repo as string,
    pkgDir,
    pkgShort,
    primaryRepo: doc.primaryRepo,
    workspace: doc.workspace as string,
    plugin: doc.plugin as string,
  };
  if (Array.isArray(doc.extraPlugins)) {
    state.extraPlugins = doc.extraPlugins.filter((x): x is string => typeof x === 'string');
  }
  if (doc.extraEnv && typeof doc.extraEnv === 'object' && !Array.isArray(doc.extraEnv)) {
    const envMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(doc.extraEnv as Record<string, unknown>)) {
      if (typeof v === 'string') envMap[k] = v;
    }
    if (Object.keys(envMap).length > 0) state.extraEnv = envMap;
  }
  if (typeof doc.guiPid === 'number' && Number.isInteger(doc.guiPid) && doc.guiPid > 0) {
    state.guiPid = doc.guiPid;
  }
  if (typeof doc.guiPort === 'number' && Number.isInteger(doc.guiPort) && doc.guiPort > 0) {
    state.guiPort = doc.guiPort;
  }
  if (typeof doc.guiToken === 'string') {
    state.guiToken = doc.guiToken;
  }
  if (typeof doc.guiUrl === 'string' && doc.guiUrl) {
    state.guiUrl = doc.guiUrl;
  }
  return state;
}

/** 将真机测试状态通过临时文件加 rename 原子持久化到指定 JSON 文件，失败时清理临时文件。 */
export function writeRdtState(stateFile: string, state: RealDeviceTestState): void {
  mkdirSync(path.dirname(stateFile), { recursive: true });
  const tmpFile = `${stateFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmpFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    let lastErr: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        renameSync(tmpFile, stateFile);
        return;
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (attempt + 1));
      }
    }
    throw lastErr;
  } catch (err) {
    try {
      rmSync(tmpFile, { force: true });
    } catch {
      // 忽略清理异常
    }
    throw err;
  }
}

/** 判断路径是否为已存在的普通文件。 */
function isExistingFile(target: string): boolean {
  try {
    return existsSync(target) && statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 在 PATH 中查找 Windows .cmd/.bat 封装文件路径。 */
function findWindowsBatchShim(command: string, env?: NodeJS.ProcessEnv): string | undefined {
  if (/\.(cmd|bat)$/i.test(command) && isExistingFile(command)) return path.resolve(command);
  if (command.includes('/') || command.includes('\\')) {
    for (const ext of ['.cmd', '.bat']) {
      if (isExistingFile(`${command}${ext}`)) return path.resolve(`${command}${ext}`);
    }
    return undefined;
  }
  const rawPath = env?.PATH ?? env?.Path ?? process.env.PATH ?? process.env.Path ?? '';
  const dirs = rawPath
    .split(path.delimiter)
    .map((d) => d.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);
  for (const dir of dirs) {
    for (const ext of ['.cmd', '.bat']) {
      const candidate = path.join(dir, `${command}${ext}`);
      if (isExistingFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/** 若 Windows .cmd 属于标准 npm Node CLI shim，直接解析目标 JS 入口绕过 cmd.exe。 */
function resolveNodeCliFromCmdShim(shimPath: string): string | undefined {
  try {
    const match = /"%dp0%\\([^"\r\n]+\.(?:js|cjs|mjs))"/i.exec(readFileSync(shimPath, 'utf8'));
    if (!match?.[1]) return undefined;
    const entry = path.resolve(path.dirname(shimPath), match[1]);
    return isExistingFile(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

/** 按 Windows cmd.exe /d /s /c 规则安全校验并引用非 Node 批处理参数。 */
function escapeCmdExeArg(arg: string): string {
  if (/[\r\n\0"&|<>^%!]/.test(arg)) {
    throw new Error('Windows batch argument contains disallowed shell metacharacter');
  }
  if (arg === '') return '""';
  if (/[\s(),;=]/.test(arg)) {
    return `"${arg.replace(/(\\*)$/, '$1$1')}"`;
  }
  return arg;
}

/** 跨平台执行外部命令。 */
export function runHostCmd(
  command: string,
  args: readonly string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv },
): HostCmdResult {
  const base: SpawnSyncOptionsWithStringEncoding = {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  if (options?.cwd !== undefined) base.cwd = options.cwd;
  if (options?.env !== undefined) base.env = options.env;

  const runViaCmd = (cmdTarget: string): HostCmdResult => {
    if (/[\r\n\0"&|<>^%!]/.test(cmdTarget)) {
      return { status: 1, stdout: '', stderr: 'invalid Windows batch command path' };
    }
    try {
      const fullLine = `"${[`"${cmdTarget}"`, ...args.map(escapeCmdExeArg)].join(' ')}"`;
      const res = spawnSync('cmd.exe', ['/d', '/s', '/c', fullLine], {
        ...base,
        windowsVerbatimArguments: true,
      });
      return {
        status: res.status ?? 1,
        stdout: typeof res.stdout === 'string' ? res.stdout : '',
        stderr: (typeof res.stderr === 'string' ? res.stderr : '') || res.error?.message || '',
      };
    } catch (err) {
      return { status: 1, stdout: '', stderr: err instanceof Error ? err.message : String(err) };
    }
  };

  if (process.platform === 'win32') {
    const isWinBatch = /\.(cmd|bat)$/i.test(command);
    if (isWinBatch) {
      const entry = resolveNodeCliFromCmdShim(command);
      if (!entry) return runViaCmd(command);
      const res = spawnSync(process.execPath, [entry, ...args], base);
      return {
        status: res.status ?? 1,
        stdout: typeof res.stdout === 'string' ? res.stdout : '',
        stderr: (typeof res.stderr === 'string' ? res.stderr : '') || res.error?.message || '',
      };
    }
    const first = spawnSync(command, [...args], base);
    if (!first.error) {
      return {
        status: first.status ?? 1,
        stdout: typeof first.stdout === 'string' ? first.stdout : '',
        stderr: typeof first.stderr === 'string' ? first.stderr : '',
      };
    }
    const shim = findWindowsBatchShim(command, options?.env);
    if (shim) {
      const entry = resolveNodeCliFromCmdShim(shim);
      if (!entry) return runViaCmd(shim);
      const res = spawnSync(process.execPath, [entry, ...args], base);
      return {
        status: res.status ?? 1,
        stdout: typeof res.stdout === 'string' ? res.stdout : '',
        stderr: (typeof res.stderr === 'string' ? res.stderr : '') || res.error?.message || '',
      };
    }
    return {
      status: first.status ?? 1,
      stdout: typeof first.stdout === 'string' ? first.stdout : '',
      stderr: (typeof first.stderr === 'string' ? first.stderr : '') || first.error.message,
    };
  }

  const res = spawnSync(command, [...args], base);
  return {
    status: res.status ?? 1,
    stdout: typeof res.stdout === 'string' ? res.stdout : '',
    stderr: (typeof res.stderr === 'string' ? res.stderr : '') || res.error?.message || '',
  };
}

/** 解析隔离 @deepseek-ai/dsh 的 JS CLI 入口路径并校验存在性。 */
export function resolveIsolatedDshEntry(dshPkgPath: string): string {
  const pkgPath = path.resolve(dshPkgPath);
  if (!existsSync(pkgPath)) {
    throw new Error(`错误：隔离宿主包不存在 (${pkgPath})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`错误：隔离宿主 package.json 不是合法 JSON (${pkgPath})：${msg}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`错误：隔离宿主 package.json 必须是 JSON 对象 (${pkgPath})`);
  }
  const manifest = parsed as { bin?: string | Record<string, string> };
  const binField = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.dsh;
  if (!binField) {
    throw new Error(`错误：隔离宿主 package.json 缺少 dsh bin 声明 (${pkgPath})`);
  }
  const entryPath = path.resolve(path.dirname(pkgPath), binField);
  if (!existsSync(entryPath)) {
    throw new Error(`错误：隔离宿主 CLI 入口不存在 (${entryPath})`);
  }
  return entryPath;
}
