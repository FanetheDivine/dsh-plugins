// meta-tools 真机测试环境定制：与原仓库一致的隔离插件配置行。
import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    cordisPatchLines: [`- id: ${JSON.stringify(ctx.pkgName)}`, '  config:', '    prefix: rdt'],
  };
}
