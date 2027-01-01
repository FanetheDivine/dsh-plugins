/**
 * 「经典 Markdown 样式」前端分包：
 * 向页面注入限定在宿主 `MarkdownText` 容器内的经典排版样式表，在停用或卸载时自动清理。
 * 导出 CLASSIC_MARKDOWN_STYLE_ID、CLASSIC_MARKDOWN_CSS 与 installClassicMarkdown。
 */
import type { Context } from '@deepseek-ai/cordis';

/** 注入经典 Markdown 样式的 `<style>` 元素 id。 */
export const CLASSIC_MARKDOWN_STYLE_ID = 'dsh-classic-markdown-style';

/** 样式来源标记，便于排查定位。 */
const CSS_OWNER = 'dsh-plugin-practical-tool-bundle: classic markdown';

/** 仅匹配宿主 `MarkdownText` 根容器，排除 `FileTypeIcon` 的 `<svg>` 与轨迹页 `_markdownPayload`/`_markdownPreview` 包裹容器。 */
const MARKDOWN_ROOT = 'div[class*="_markdown"]:where([class$="_markdown"], [class*="_markdown "])';

/** 经典 Markdown 样式表，作用域限定在宿主 `MarkdownText` 的 `<div>` 根容器。 */
export const CLASSIC_MARKDOWN_CSS = [
  `${MARKDOWN_ROOT} {`,
  '  text-spacing-trim: normal;',
  '  line-break: auto;',
  '  --dsw-font-markdown-h1: 700 calc(21px + var(--dsh-content-font-delta)) / calc(30px + var(--dsh-content-font-delta)) var(--dsw-font-family);',
  '  --dsw-font-markdown-h1-line-height: calc(30px + var(--dsh-content-font-delta));',
  '  --dsw-font-markdown-h1-font-size: calc(21px + var(--dsh-content-font-delta));',
  '  --dsw-font-markdown-h2: 700 calc(19px + var(--dsh-content-font-delta)) / calc(28px + var(--dsh-content-font-delta)) var(--dsw-font-family);',
  '  --dsw-font-markdown-h2-line-height: calc(28px + var(--dsh-content-font-delta));',
  '  --dsw-font-markdown-h2-font-size: calc(19px + var(--dsh-content-font-delta));',
  '  --dsw-font-markdown-h3: 700 calc(18px + var(--dsh-content-font-delta)) / calc(26px + var(--dsh-content-font-delta)) var(--dsw-font-family);',
  '  --dsw-font-markdown-h3-line-height: calc(26px + var(--dsh-content-font-delta));',
  '  --dsw-font-markdown-h3-font-size: calc(18px + var(--dsh-content-font-delta));',
  '  --dsw-alias-markdown-inline-code: var(--dsw-static-neutral-50);',
  '  --dsh-markdown-image-stroke: none;',
  '}',
  `body[data-ds-dark-theme] ${MARKDOWN_ROOT} {`,
  '  --dsw-alias-markdown-inline-code: var(--dsw-static-neutral-800);',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) {`,
  '  --dsl-markdown-paragraph-gap: 16px;',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) blockquote > * {`,
  '  --dsl-markdown-paragraph-gap: 16px;',
  '}',
  `${MARKDOWN_ROOT} strong {`,
  '  font-weight: 600;',
  '}',
  // 仅覆盖标题字重（特异性低于宿主轨迹页紧凑排版选择器），字号与行高由根容器上的 --dsw-font-markdown-h1..h3 令牌驱动。
  `${MARKDOWN_ROOT} h1,`,
  `${MARKDOWN_ROOT} h2,`,
  `${MARKDOWN_ROOT} h3 {`,
  '  font-weight: 700;',
  '}',
  `${MARKDOWN_ROOT} h4,`,
  `${MARKDOWN_ROOT} :where(h5, h6) {`,
  '  font-weight: 600;',
  '}',
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] :is(h1, h2, h3, h4, h5, h6) {`,
  '  font-weight: 600;',
  '}',
  `${MARKDOWN_ROOT} :where(h1, h2, h3, h4, h5, h6) strong {`,
  '  font-weight: inherit;',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) a,`,
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) [class*="_fileLink"] {`,
  '  color: var(--dsw-alias-link);',
  '  text-decoration: none;',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) a:focus {`,
  '  outline: none;',
  '  text-decoration: underline dotted var(--dsw-alias-link);',
  '  text-underline-offset: 3px;',
  '}',
  '@media (hover: hover) {',
  `  ${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) a:hover {`,
  '    outline: none;',
  '    text-decoration: underline dotted var(--dsw-alias-link);',
  '    text-underline-offset: 3px;',
  '  }',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) [class*="_fileMention"] {`,
  '  color: var(--dsw-alias-link);',
  '  font-weight: 500;',
  '  text-decoration: none;',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) [class*="_fileMention"]:focus:not([data-ref-chip="browser-tab"]) {`,
  '  text-decoration: underline dotted var(--dsw-alias-link);',
  '  text-underline-offset: 3px;',
  '}',
  '@media (hover: hover) {',
  `  ${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) [class*="_fileMention"]:hover {`,
  '    outline: none;',
  '    text-decoration: underline dotted var(--dsw-alias-link);',
  '    text-underline-offset: 3px;',
  '  }',
  '}',
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] a,`,
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] [class*="_fileMention"] {`,
  '  font-weight: inherit;',
  '  color: inherit;',
  '  text-decoration: underline dotted;',
  '}',
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] a:focus,`,
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] [class*="_fileMention"]:focus {`,
  '  text-decoration-color: currentColor;',
  '}',
  '@media (hover: hover) {',
  `  ${MARKDOWN_ROOT}[data-markdown-variant="compact"] a:hover,`,
  `  ${MARKDOWN_ROOT}[data-markdown-variant="compact"] [class*="_fileMention"]:hover {`,
  '    text-decoration-color: currentColor;',
  '  }',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) {`,
  '  padding-left: 18px;',
  '}',
  `${MARKDOWN_ROOT} li {`,
  '  padding-inline-start: 0;',
  '}',
  // 用 :where() 将特异性保持在 (0,2,2)，高于宿主基础列表规则 (0,2,1) 且让位于轨迹页预览紧凑间距规则 (0,3,2)。
  `${MARKDOWN_ROOT}:where(:not([data-markdown-variant="compact"])) li:not(:first-child) {`,
  '  margin-top: 6px;',
  '}',
  `${MARKDOWN_ROOT}:where(:not([data-markdown-variant="compact"])) :where(ul, ol)[data-loose] > li:not(:first-child) {`,
  '  margin-top: 6px;',
  '}',
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] :is(ul, ol)[data-loose] > li:not(:first-child) {`,
  '  margin-top: 2px;',
  '}',
  `${MARKDOWN_ROOT} li > :is(ul, ol):first-child {`,
  '  margin-top: 0;',
  '}',
  `${MARKDOWN_ROOT} ol ol,`,
  `${MARKDOWN_ROOT} ol ol ol {`,
  '  list-style-type: decimal;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol {`,
  '  list-style-position: inside;',
  '  padding-left: 0;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol li p {`,
  '  display: inline;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol li p > button[class*="_imageButton"] {`,
  '  margin-block: 0;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol li p:has(> button[class*="_imageButton"] ~ button[class*="_imageButton"]):not(:has(> :not(button[class*="_imageButton"])))::before,`,
  `${MARKDOWN_ROOT} :where(ul, ol) ol li p:has(> button[class*="_imageButton"] ~ button[class*="_imageButton"]):not(:has(> :not(button[class*="_imageButton"])))::after {`,
  '  content: none;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol li:has(> p:first-child > button[class*="_imageButton"] ~ button[class*="_imageButton"]):not(:has(> p:first-child > :not(button[class*="_imageButton"]))) {`,
  '  padding-top: 0;',
  '}',
  `${MARKDOWN_ROOT} :where(ul, ol) ol li:has(> p:last-child > button[class*="_imageButton"] ~ button[class*="_imageButton"]):not(:has(> p:last-child > :not(button[class*="_imageButton"]))) {`,
  '  padding-bottom: 0;',
  '}',
  `${MARKDOWN_ROOT} blockquote {`,
  '  position: static;',
  '  color: inherit;',
  '  border-left: 2px solid var(--dsw-alias-label-caption);',
  '  padding-left: 14px;',
  '}',
  `${MARKDOWN_ROOT} blockquote::before {`,
  '  content: none;',
  '  display: none;',
  '}',
  `${MARKDOWN_ROOT}[data-markdown-variant="compact"] blockquote {`,
  '  padding-left: 8px;',
  '}',
  `${MARKDOWN_ROOT} :not(pre) > code {`,
  '  border: 0.5px solid var(--dsw-alias-border-l1);',
  '}',
  `${MARKDOWN_ROOT}:not([data-markdown-variant="compact"]) :not(pre) > code {`,
  '  display: inline-flex;',
  '  align-items: center;',
  '  box-decoration-break: slice;',
  '  padding: 0 5px;',
  '}',
].join('\n');

/**
 * 挂载经典 Markdown 样式表，在子插件停用或卸载时自动清理。
 * @param ctx - 子插件上下文。
 */
export function installClassicMarkdown(ctx: Context): void {
  ctx.effect(() => {
    if (typeof document === 'undefined' || document.head === null) return () => undefined;
    let style = document.getElementById(CLASSIC_MARKDOWN_STYLE_ID);
    if (style === null) {
      style = document.createElement('style');
      style.setAttribute('id', CLASSIC_MARKDOWN_STYLE_ID);
      style.setAttribute('data-plugin-css', CSS_OWNER);
      document.head.appendChild(style);
    }
    style.textContent = CLASSIC_MARKDOWN_CSS;
    return () => {
      style.remove();
    };
  }, 'dsh-plugin-practical-tool-bundle: classic markdown style');
}
