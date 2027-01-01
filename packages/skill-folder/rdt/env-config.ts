// skill-folder 真机测试环境定制：使用官方 web 默认 profile 初始化并配置空 folders 起始态。
import type { RdtEnvCustomization } from '../../../.dsh/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    profileMode: 'web',
    cordisPatchLines: [
      `- id: ${JSON.stringify(ctx.pkgName)}`,
      '  config:',
      '    folders: []',
      '# 技能工具与技能来源由官方 web 默认 profile 的 agent preset 提供；不在根作用域覆写 tool-skill。',
    ],
  };
}
