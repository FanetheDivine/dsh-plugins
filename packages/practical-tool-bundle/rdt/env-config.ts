// practical-tool-bundle 真机测试环境定制：配置组合包 preset、探测环境变量、自定义 mock provider 与工作区样本文件。
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function configureRdtEnv(): RdtEnvCustomization {
  return {
    cordisPatchLines: [
      '# 插件不提供根行配置项，功能行由包内 cordis.patch.yml 装载。',
      '- id: agent-preset-registry',
      '  config:',
      '    default: standard',
      '    legacyEnabled: true',
    ],
    extraEnv: {
      DSH_PRACTICAL_TOOLS_PROBE: process.env.DSH_PRACTICAL_TOOLS_PROBE ?? '1',
    },
    mockProviderPath: path.join(DIR, 'mock-provider.ts'),
    seedWorkspace({ workspace }) {
      mkdirSync(path.join(workspace, 'src'), { recursive: true });
      writeFileSync(
        path.join(workspace, 'src', 'sample.ts'),
        "export const sample = 'isolated-workspace';\n",
        'utf8',
      );
    },
  };
}
