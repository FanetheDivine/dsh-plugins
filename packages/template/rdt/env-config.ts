// template 插件真机测试环境定制：注入默认演示前缀 rdt 并启用 standard 默认预设。
import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    defaultPreset: 'standard',
    cordisPatchLines: [`- id: ${JSON.stringify(ctx.pkgName)}`, '  config:', '    prefix: rdt'],
  };
}
