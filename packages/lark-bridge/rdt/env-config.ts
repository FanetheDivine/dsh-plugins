// lark-bridge 真机测试环境定制：先安装本地 meta-tools，保留三行插件补丁并叠加隔离 workspaceRoot 与自定义 mock provider。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toLinuxPath } from '../../../.agents/skills/real-device-test/scripts/plugin-ops.ts';
import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function configureRdtEnv(ctx: {
  readonly pkgName: string;
  readonly workspace: string;
}): RdtEnvCustomization {
  return {
    preserveExistingPatch: true,
    extraPlugins: ['meta-tools'],
    cordisPatchLines: [
      `- id: ${JSON.stringify(ctx.pkgName)}`,
      '  config:',
      `    workspaceRoot: ${JSON.stringify(toLinuxPath(ctx.workspace))}`,
    ],
    mockProviderPath: path.join(DIR, 'mock-provider.ts'),
  };
}
