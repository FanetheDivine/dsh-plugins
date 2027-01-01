/**
 * 侧边栏 Markdown 渲染正文：对齐宿主 MarkdownBody 的 DOM 结构与 frontmatter 字段展示，
 * 并通过 `MarkdownDelegateProvider` 让本地文件链接渲染为可点击按钮。
 */
import {
  MarkdownDelegateProvider,
  type MarkdownLabels,
  type MarkdownPathImages,
  MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives';
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { loadClientChunk } from '../chunk-loader.ts';
import { markdownImageUrl, openMarkdownFileLink } from './markdown-link.ts';
import { MARKDOWN_BODY_CSS } from './sft-styles.ts';

/** 样式标签 DOM id。 */
export const MARKDOWN_BODY_STYLE_ID = 'dsh-sft-markdown-body-style';

/** 开头 YAML frontmatter 匹配正则，与宿主 `markdown/frontmatter.ts` 对齐。 */
const FRONTMATTER_RE =
  /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u;

/**
 * 挂载侧边栏 Markdown 正文样式，返回清理函数。
 */
export function installMarkdownBodyStyle(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  let style = document.getElementById(MARKDOWN_BODY_STYLE_ID) as HTMLStyleElement | null;
  if (style === null) {
    style = document.createElement('style');
    style.id = MARKDOWN_BODY_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = MARKDOWN_BODY_CSS;
  return () => {
    document.getElementById(MARKDOWN_BODY_STYLE_ID)?.remove();
  };
}

/** 侧边栏 Markdown 正文槽位传入属性最小视图。 */
export interface MarkdownBodySlotProps {
  readonly resourceAddress: string;
  readonly content?: {
    readonly kind?: string;
    readonly text?: string;
    readonly eof?: boolean;
  };
  readonly wrap?: boolean;
  readonly scrollportRef?: (el: HTMLElement | null) => void;
  readonly sessionId?: string;
  readonly useResource?: (address: string) =>
    | {
        readonly value?: {
          readonly absolutePath?: string;
        };
      }
    | undefined;
  readonly t?: (key: string) => string;
}

/** 按需加载的 frontmatter 字段列表输入。 */
interface LazyFrontmatterFieldsProps {
  readonly source: string;
}

/** 加载前与加载失败时展示 frontmatter 原文。 */
function FrontmatterSource({ source }: LazyFrontmatterFieldsProps): ReactNode {
  return <pre className="dsh-sft-md-frontmatter-source">{source}</pre>;
}

/** 按需加载 frontmatter 字段列表分包，避免 YAML 解析器进入主分包。 */
function LazyFrontmatterFields({ source }: LazyFrontmatterFieldsProps): ReactNode {
  const [Fields, setFields] = useState<ComponentType<LazyFrontmatterFieldsProps> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadClientChunk<{
      readonly FrontmatterFields: ComponentType<LazyFrontmatterFieldsProps>;
    }>(
      'client.sft-md-frontmatter.js',
      process.env.VITEST ? () => import('./md-frontmatter.tsx') : undefined,
    ).then(
      (mod) => {
        if (!cancelled) setFields(() => mod.FrontmatterFields);
      },
      (error: unknown) => {
        console.error('[dsh-sft] frontmatter chunk failed', error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (Fields === null) return <FrontmatterSource source={source} />;
  return <Fields source={source} />;
}

/** 分离 Markdown 文档顶部的 YAML frontmatter。 */
function splitFrontmatter(
  text: string,
): { readonly source: string; readonly body: string } | undefined {
  const match = FRONTMATTER_RE.exec(text);
  if (match === null) return undefined;
  return { source: match[1] ?? '', body: text.slice(match[0].length) };
}

/** 侧边栏 Markdown 渲染正文入口。 */
export function MarkdownDocBody(props: MarkdownBodySlotProps): ReactNode {
  const resource = props.useResource?.(props.resourceAddress);
  const absolutePath = resource?.value?.absolutePath;
  const text = props.content?.text ?? '';
  const split = useMemo(() => splitFrontmatter(text), [text]);

  const labels = useMemo<MarkdownLabels>(() => {
    const t = props.t;
    return {
      code: {
        copyLabel: t?.('code.copy') ?? 'Copy',
        copiedLabel: t?.('code.copied') ?? 'Copied',
        toolbarLabels: {
          codeLabel: t?.('codeBlock.title') ?? 'Code',
          wrapLabel: t?.('codeBlock.wrap') ?? 'Wrap',
          unwrapLabel: t?.('codeBlock.unwrap') ?? 'Unwrap',
        },
      },
      footnotes: t?.('footnotes') ?? 'Footnotes',
    };
  }, [props.t]);

  const pathImages = useMemo<MarkdownPathImages>(
    () => ({
      resolve: (value) =>
        markdownImageUrl(
          typeof document === 'undefined' ? '' : document.baseURI,
          absolutePath,
          value,
        ),
    }),
    [absolutePath],
  );

  const openFile = useCallback(
    (targetPath: string, options?: { readonly line?: number }) => {
      openMarkdownFileLink({
        destination: targetPath,
        line: options?.line,
        sessionId: props.sessionId,
        documentPath: absolutePath,
        resourceAddress: props.resourceAddress,
      });
    },
    [absolutePath, props.resourceAddress, props.sessionId],
  );

  if (props.content?.kind !== 'text') return null;

  return (
    <div className="dsh-sft-md-document" data-document-markdown="true">
      {split === undefined ? null : (
        <div className="dsh-sft-md-frontmatter" data-document-frontmatter="true">
          <LazyFrontmatterFields source={split.source} />
        </div>
      )}
      <MarkdownDelegateProvider openFile={openFile}>
        <MarkdownText
          text={split?.body ?? text}
          streaming={!props.content.eof}
          labels={labels}
          pathImages={pathImages}
        />
      </MarkdownDelegateProvider>
    </div>
  );
}
