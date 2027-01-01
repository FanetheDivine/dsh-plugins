// skill-folder 真机测试环境定制：使用官方 web 默认 profile 初始化、配置空 folders 起始态，并在隔离 DSH_HOME 写入样本全局技能。
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { RdtEnvCustomization } from '../../../.agents/skills/real-device-test/scripts/setup-env.ts';

export function configureRdtEnv(ctx: { readonly pkgName: string }): RdtEnvCustomization {
  return {
    profileMode: 'web',
    cordisPatchLines: [
      `- id: ${JSON.stringify(ctx.pkgName)}`,
      '  config:',
      '    folders: []',
      '# 技能工具与技能来源由官方 web 默认 profile 的 agent preset 提供；不在根作用域覆写 tool-skill。',
    ],
    seedWorkspace({ dshHome }) {
      const alphaDir = path.join(dshHome, 'skills', 'rdt-alpha');
      const betaDir = path.join(dshHome, 'skills', 'rdt-beta');
      mkdirSync(alphaDir, { recursive: true });
      mkdirSync(betaDir, { recursive: true });
      writeFileSync(
        path.join(alphaDir, 'SKILL.md'),
        [
          '---',
          'name: rdt-alpha',
          'description: Isolated real-device test sample skill alpha.',
          '---',
          '',
          'Sample skill alpha for isolated real-device testing.',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        path.join(betaDir, 'SKILL.md'),
        [
          '---',
          'name: rdt-beta',
          'description: Isolated real-device test sample skill beta.',
          '---',
          '',
          'Sample skill beta for isolated real-device testing.',
          '',
        ].join('\n'),
        'utf8',
      );
    },
  };
}
