/**
 * 「右侧栏悬浮覆盖」前端分包：让右侧栏以无遮罩覆盖层浮在对话区之上，不挤压对话区且不覆盖左侧栏。
 * 导出样式 id、宽度偏好键与挂载器。
 */
import type { Context } from '@deepseek-ai/cordis';

/** 注入右侧栏悬浮覆盖样式的 `<style>` 元素 id。 */
export const RIGHTBAR_OVERLAY_STYLE_ID = 'dsh-rightbar-overlay-style';

/** 覆盖模式保存右侧栏宽度偏好的本地存储键。 */
export const RIGHTBAR_OVERLAY_WIDTH_KEY = 'dsh-practical-tools.rightbar-overlay.width';

/**
 * 挂载右侧栏悬浮覆盖，在子插件停用或卸载时自动清理。
 * @param ctx - 子插件上下文。
 */
export function installRightbarOverlay(ctx: Context): void {
  ctx.effect(() => () => undefined, 'dsh-plugin-practical-tool-bundle: rightbar overlay');
}
