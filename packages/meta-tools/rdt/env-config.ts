// meta-tools 真机测试环境定制：使用合法插件行配置并启用 standard 默认预设。
import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    cordisPatchLines: [
      `- id: ${JSON.stringify(ctx.pkgName)}`,
      '- id: agent-preset-registry',
      '  config:',
      '    default: standard',
      '    legacyEnabled: true',
    ],
  };
}
