// better-mcp 真机测试环境定制：启用 standard 默认预设并复制本地测试 MCP 服务器脚本到隔离 profile 目录。
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    defaultPreset: 'standard',
    cordisPatchLines: [`- id: ${JSON.stringify(ctx.pkgName)}`],
    seedWorkspace({ profileDir }) {
      copyFileSync(
        path.join(DIR, 'test-mcp-server.ts'),
        path.join(profileDir, 'test-mcp-server.ts'),
      );
    },
  };
}
