/**
 * 侧边栏 Markdown frontmatter 字段列表：按需分包加载，解析 YAML 顶层映射并渲染字段，
 * 非法 YAML 或非映射文档回退展示 frontmatter 原文。
 */
import { type ReactNode, useMemo } from 'react';
import { isMap, isNode, isScalar, parseDocument } from 'yaml';

/** frontmatter 字段列表输入。 */
export interface FrontmatterFieldsProps {
  readonly source: string;
}

/** 一条 frontmatter 顶层字段；`block` 标记集合或别名值的原始 YAML。 */
interface FrontmatterField {
  readonly key: string;
  readonly value: string;
  readonly block: boolean;
}

/** 读取 YAML 节点的展示文本。 */
function nodeText(source: string, node: unknown): string {
  if (isScalar(node) && typeof node.value === 'string') return node.value.trimEnd();
  if (!isNode(node)) return '';
  const [start, end] = node.range ?? [0, 0];
  const indent = start - source.lastIndexOf('\n', start - 1) - 1;
  return source
    .slice(start, end)
    .replace(new RegExp(`\\n {0,${indent}}`, 'gu'), '\n')
    .trimEnd();
}

/** 解析 frontmatter 顶层映射字段，非法 YAML 或非映射返回 `undefined`。 */
function parseFrontmatterFields(source: string): readonly FrontmatterField[] | undefined {
  const parsed = parseDocument(source);
  if (parsed.errors.length > 0) return undefined;
  if (parsed.contents === null) return [];
  if (!isMap(parsed.contents)) return undefined;
  return parsed.contents.items.map(({ key, value }) => ({
    key: nodeText(source, key),
    value: nodeText(source, value),
    block: isNode(value) && !isScalar(value),
  }));
}

/** 渲染 frontmatter 字段列表，非法 YAML 时展示原文。 */
export function FrontmatterFields({ source }: FrontmatterFieldsProps): ReactNode {
  const fields = useMemo(() => parseFrontmatterFields(source), [source]);
  if (fields === undefined) {
    return <pre className="dsh-sft-md-frontmatter-source">{source}</pre>;
  }
  if (fields.length === 0) return null;
  return (
    <dl className="dsh-sft-md-fields">
      {fields.map((field) => (
        <div key={`${field.key}:${field.value}`} className="dsh-sft-md-field">
          <dt className="dsh-sft-md-key">{field.key}</dt>
          <dd className={field.block ? 'dsh-sft-md-block' : 'dsh-sft-md-value'}>{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}
