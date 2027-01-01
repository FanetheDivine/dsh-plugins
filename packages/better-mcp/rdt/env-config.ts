// better-mcp 真机测试环境定制：指定插件专属 mock provider。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { RdtEnvCustomization } from '../../../.dsh/skills/real-device-test/scripts/setup-env.ts';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    cordisPatchLines: [`- id: ${JSON.stringify(ctx.pkgName)}`],
    mockProviderPath: path.join(DIR, 'mock-provider.ts'),
  };
}
