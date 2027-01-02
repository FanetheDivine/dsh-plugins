/**
 * 侧边栏底部快捷按钮：以 DSH 官方内置 `IconSkillOutlineRegular` 图标呈现入口，
 * 点击后打开本插件详情页的「设置」配置面板。
 * 导出 sidebarActionStyleText 与 SidebarAction。
 */
import { IconSkillOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client';
import type { JSX } from 'react';

import type { SidebarActionProps } from './register.ts';

/** 侧边栏快捷按钮局部样式表，随组件挂载与卸载自动管理。 */
export const sidebarActionStyleText = String.raw`
.sf-sidebar-entry {
  display: flex;
  flex: none;
  align-items: center;
  min-width: 0;
}
.sf-sidebar-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--dsw-alias-menu-icon);
  cursor: pointer;
  line-height: 1;
}
.sf-sidebar-action:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
@media (hover: hover) {
  .sf-sidebar-action:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
[data-sidebar-collapsed] [class*="footerActions"]:has([data-dsh-part='entry'][data-rail='rail']) {
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
`;

/** 侧边栏底部技能文件夹快捷按钮组件。 */
export function SidebarAction({ t, wide, openConfig }: SidebarActionProps): JSX.Element {
  const label = t('sidebar.shortcut');
  return (
    <div className="sf-sidebar-entry" data-dsh-part="entry" data-rail={wide ? undefined : 'rail'}>
      <style data-skill-folder-sidebar-styles="">{sidebarActionStyleText}</style>
      <Tooltip label={label} side={wide ? 'top' : 'right'} delayMs={0} focusDelayMs={0} portal>
        <button
          type="button"
          className="sf-sidebar-action"
          data-skill-folder-sidebar-action=""
          aria-label={label}
          onClick={openConfig}
        >
          <IconSkillOutlineRegular size={18} />
        </button>
      </Tooltip>
    </div>
  );
}
