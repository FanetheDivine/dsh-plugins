// meta-tools 真机测试环境定制：启用默认隔离插件行。
import type { RdtEnvCustomization } from '../../../.dsh/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    cordisPatchLines: [`- id: ${JSON.stringify(ctx.pkgName)}`],
  };
}
