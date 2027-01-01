// git-gui 插件真机测试环境定制：启用 standard 默认预设并挂载本包默认配置。
import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

/** 返回 git-gui 隔离真机环境定制项。 */
export function configureRdtEnv(): RdtEnvCustomization {
  return {
    defaultPreset: 'standard',
  };
}
