// 前端字典与命名空间：导出 NS、GitGuiKey、zh 与 en，中文字典作为键集事实源。

/** 前端使用的字典命名空间，与插件包名一致。 */
export const NS = 'dsh-plugin-git-gui';

/** 中文字典。 */
export const zh = {
  'panel.title': 'Git GUI',
  'panel.placeholder': 'VS Code 风格 Git GUI 面板即将上线。',
} as const;

/** 英文字典，键集与中文一致。 */
export const en: Record<GitGuiKey, string> = {
  'panel.title': 'Git GUI',
  'panel.placeholder': 'VS Code style Git GUI panel is coming soon.',
};

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Git GUI 前端文案，键集取自中文字典。 */
    'dsh-plugin-git-gui': GitGuiKey;
  }
}

/** Git GUI 前端可用的字典键。 */
export type GitGuiKey = keyof typeof zh;
