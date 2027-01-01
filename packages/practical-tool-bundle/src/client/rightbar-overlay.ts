/**
 * 「右侧栏悬浮覆盖」前端分包：让右侧栏以无遮罩覆盖层浮在对话区之上，不挤压对话区且不覆盖左侧栏。
 * 导出纯几何函数、样式表、宽度偏好键与挂载器。
 */
import type { Context } from '@deepseek-ai/cordis';

/** 注入右侧栏悬浮覆盖样式的 `<style>` 元素 id。 */
export const RIGHTBAR_OVERLAY_STYLE_ID = 'dsh-rightbar-overlay-style';

/** 覆盖模式保存右侧栏宽度偏好的本地存储键。 */
export const RIGHTBAR_OVERLAY_WIDTH_KEY = 'dsh-practical-tools.rightbar-overlay.width';

/** 宿主保存左右列宽偏好的本地存储键，仅只读用于初始化覆盖宽度。 */
const HOST_WIDTHS_KEY = 'dsh.layout.widths';

/** 样式来源标记，便于排查定位。 */
const CSS_OWNER = 'dsh-plugin-practical-tool-bundle: rightbar overlay';

/** frame 上的覆盖标记属性，样式规则以此为作用域。 */
const OVERLAY_ATTRIBUTE = 'data-ptb-rightbar-overlay';

/** frame 上追加的覆盖宽度自定义属性，面板与手柄按此定位。 */
const WIDTH_VARIABLE = '--ptb-rightbar-width';

/** 宿主窄屏自动全屏阈值，与宿主布局抽屉断点一致。 */
export const RIGHTBAR_OVERLAY_NARROW_BREAKPOINT = 768;

/** 宿主右侧栏最小宽度。 */
export const RIGHTBAR_OVERLAY_MIN_WIDTH = 300;

/** 无宽度偏好时按框架宽度取的比例，与宿主首次打开右侧栏的默认比例一致。 */
export const RIGHTBAR_OVERLAY_DEFAULT_RATIO = 0.45;

/** 右侧栏悬浮覆盖样式表：中间列跨两列、面板宽度与手柄位置按覆盖宽度、右侧栏列让出点击。 */
export const RIGHTBAR_OVERLAY_CSS = [
  `div:has(> [data-rightbar-col])[${OVERLAY_ATTRIBUTE}="on"] > div:has(+ [data-rightbar-col]) {`,
  '  grid-column: 2 / -1;',
  '}',
  `div:has(> [data-rightbar-col])[${OVERLAY_ATTRIBUTE}="on"] > [data-rightbar-col] {`,
  '  pointer-events: none;',
  '}',
  `div:has(> [data-rightbar-col])[${OVERLAY_ATTRIBUTE}="on"] [data-sidebar-right-panel] {`,
  `  --dsh-sidebar-right-panel-width: var(${WIDTH_VARIABLE}) !important;`,
  '}',
  `div:has(> [data-rightbar-col])[${OVERLAY_ATTRIBUTE}="on"] > [data-side="rightbar"] {`,
  `  left: calc(100% - var(${WIDTH_VARIABLE})) !important;`,
  '  margin-left: 0;',
  '}',
  // 右侧栏撑满到左侧栏边界时两个手柄重合，各自只占边界一侧，左侧栏手柄保持可拖。
  `div:has(> [data-rightbar-col])[${OVERLAY_ATTRIBUTE}="on"] > [data-side="sidebar"] {`,
  '  margin-left: -8px;',
  '}',
].join('\n');

/** 右侧栏悬浮覆盖几何输入。 */
export interface RightbarOverlayGeometryInput {
  /** 宿主 frame 渲染宽度。 */
  readonly frameWidth: number;
  /** 左侧栏列渲染宽度；宿主隐藏左侧栏时为 0。 */
  readonly sidebarWidth: number;
  /** 宿主右侧栏是否处于全屏表现。 */
  readonly rightbarFullscreen: boolean;
  /** 框架宽度是否低于宿主窄屏自动全屏阈值。 */
  readonly narrow: boolean;
  /** 已保存的覆盖宽度偏好，可为空。 */
  readonly storedWidth: number | null;
  /** 宿主当前右侧栏面板宽度，可为 0 或缺失。 */
  readonly hostWidth: number;
}

/** 右侧栏悬浮覆盖几何结果。 */
export interface RightbarOverlayState {
  /** 是否启用覆盖呈现。 */
  readonly overlayActive: boolean;
  /** 未夹取的偏好宽度。 */
  readonly preferredWidth: number;
  /** 夹取后的最终宽度。 */
  readonly width: number;
  /** 最大宽度：框架宽度减左侧栏渲染宽度。 */
  readonly maxWidth: number;
  /** 最小宽度与最大宽度中的较小值，可用空间不足 300px 时取可用宽度。 */
  readonly lowerBound: number;
}

/** 把未知数值规范为有限数，否则回落给定值。 */
function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * 解析本地存储中的宽度偏好字符串。
 * @param raw - 本地存储读到的原始字符串。
 * @returns 有效正数宽度；空串、非数字、零与负数返回 `null`。
 */
export function parseRightbarOverlayWidth(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * 在框架宽度与左侧栏宽度约束下夹取右侧栏宽度。
 * @param requested - 期望宽度。
 * @param frameWidth - 框架宽度。
 * @param sidebarWidth - 左侧栏渲染宽度。
 * @returns 夹取后的整数宽度，不超过框架宽度减左侧栏宽度。
 */
export function clampRightbarOverlayWidth(
  requested: number,
  frameWidth: number,
  sidebarWidth: number,
): number {
  const frame = Math.max(0, finiteOr(frameWidth, 0));
  const sidebar = Math.max(0, finiteOr(sidebarWidth, 0));
  const maxWidth = Math.max(0, Math.floor(frame - sidebar));
  const lowerBound = Math.min(RIGHTBAR_OVERLAY_MIN_WIDTH, maxWidth);
  const target = Math.max(lowerBound, finiteOr(requested, lowerBound));
  return Math.min(maxWidth, Math.round(target));
}

/**
 * 按指针横向增量计算拖拽后的右侧栏宽度，向左拖变宽。
 * @param startWidth - 拖拽起点宽度。
 * @param deltaX - 当前指针横坐标减起点横坐标。
 * @param frameWidth - 框架宽度。
 * @param sidebarWidth - 左侧栏渲染宽度。
 * @returns 夹取后的整数宽度。
 */
export function dragRightbarOverlayWidth(
  startWidth: number,
  deltaX: number,
  frameWidth: number,
  sidebarWidth: number,
): number {
  const dx = Number.isFinite(deltaX) ? deltaX : 0;
  const start = Number.isFinite(startWidth) ? startWidth : RIGHTBAR_OVERLAY_MIN_WIDTH;
  return clampRightbarOverlayWidth(start - dx, frameWidth, sidebarWidth);
}

/**
 * 由几何输入解出覆盖是否启用、偏好宽度与最终宽度。
 * @param input - 框架、左侧栏、宿主表现与宽度偏好。
 * @returns 覆盖状态与宽度结果。
 */
export function resolveRightbarOverlayState(
  input: RightbarOverlayGeometryInput,
): RightbarOverlayState {
  const frameWidth = Math.max(0, finiteOr(input.frameWidth, 0));
  const sidebarWidth = Math.max(0, finiteOr(input.sidebarWidth, 0));
  const maxWidth = Math.max(0, Math.floor(frameWidth - sidebarWidth));
  const lowerBound = Math.min(RIGHTBAR_OVERLAY_MIN_WIDTH, maxWidth);
  const stored =
    input.storedWidth !== null && Number.isFinite(input.storedWidth) && input.storedWidth > 0
      ? input.storedWidth
      : null;
  const host = Number.isFinite(input.hostWidth) && input.hostWidth > 0 ? input.hostWidth : null;
  const preferredWidth = stored ?? host ?? Math.floor(frameWidth * RIGHTBAR_OVERLAY_DEFAULT_RATIO);
  const width = Math.min(maxWidth, Math.max(lowerBound, Math.round(preferredWidth)));
  return {
    overlayActive: frameWidth > 0 && !input.rightbarFullscreen && !input.narrow,
    preferredWidth: Math.round(preferredWidth),
    width,
    maxWidth,
    lowerBound,
  };
}

/** 定位到的宿主布局节点。 */
interface RightbarOverlayTargets {
  readonly frame: HTMLElement;
  readonly rightbarCol: HTMLElement;
  readonly sidebarCol: HTMLElement | null;
}

/** 在文档中查找宿主 frame、右侧栏列与左侧栏列。 */
function locateTargets(): RightbarOverlayTargets | undefined {
  const rightbarCol = document.querySelector<HTMLElement>('[data-rightbar-col]');
  if (rightbarCol === null) return undefined;
  const frame = rightbarCol.parentElement;
  if (frame === null) return undefined;
  const centerCol = rightbarCol.previousElementSibling;
  const sidebarCol = centerCol === null ? null : centerCol.previousElementSibling;
  return {
    frame,
    rightbarCol,
    sidebarCol: sidebarCol instanceof HTMLElement ? sidebarCol : null,
  };
}

/** 安全读取本地存储，不可用时返回空串。 */
function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 安全写入本地存储，不可用时忽略。 */
function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // 本地存储不可用时只在当前页面生命周期内保留宽度偏好。
  }
}

/** 读取宿主已保存的右侧栏宽度偏好，仅作覆盖模式首次启用的初值。 */
function readHostSavedWidth(): number | null {
  const raw = readStorage(HOST_WIDTHS_KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const value: unknown = Reflect.get(parsed, 'rightbar');
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** 读取宿主面板行内宽度，全屏表现下的 `calc(...)` 视为缺失。 */
function readHostPanelWidth(frame: HTMLElement): number | null {
  const panel = frame.querySelector<HTMLElement>('[data-sidebar-right-panel]');
  if (panel === null) return null;
  const raw = panel.style.getPropertyValue('--dsh-sidebar-right-panel-width').trim();
  if (!raw.endsWith('px')) return null;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * 挂载右侧栏悬浮覆盖控制器。
 * @returns 释放函数：移除标记、自定义属性与全部观察器。
 */
function mountRightbarOverlay(): () => void {
  let targets: RightbarOverlayTargets | undefined;
  let preferredWidth: number | null =
    parseRightbarOverlayWidth(readStorage(RIGHTBAR_OVERLAY_WIDTH_KEY)) ?? readHostSavedWidth();
  let resizeObserver: ResizeObserver | undefined;
  let frameObserver: MutationObserver | undefined;
  let parentObserver: MutationObserver | undefined;
  let retryFrame: number | null = null;
  let retriesLeft = 120;
  let disposed = false;
  let dragCleanup: (() => void) | null = null;

  /** 读取 frame 当前生效的覆盖宽度。 */
  const readAppliedWidth = (frame: HTMLElement): number | null => {
    const raw = frame.style.getPropertyValue(WIDTH_VARIABLE).trim();
    if (!raw.endsWith('px')) return null;
    const value = Number.parseFloat(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  };

  /** 捕获阶段接管宿主右侧栏手柄拖拽，指针释放后写入宽度偏好。 */
  const onPointerDown = (event: PointerEvent): void => {
    if (disposed || targets === undefined || dragCleanup !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const handle = target?.closest<HTMLElement>('[data-side="rightbar"]') ?? null;
    if (handle === null) return;
    const frame = targets.frame;
    if (!frame.contains(handle)) return;
    if (frame.getAttribute(OVERLAY_ATTRIBUTE) !== 'on') return;
    event.preventDefault();
    event.stopPropagation();
    const sidebarCol = targets.sidebarCol;
    const startX = event.clientX;
    const startWidth = readAppliedWidth(frame) ?? preferredWidth ?? RIGHTBAR_OVERLAY_MIN_WIDTH;
    const pointerId = event.pointerId;
    let latestX = startX;
    let raf: number | null = null;
    let finished = false;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      // 捕获失败时仍按事件流继续拖拽。
    }
    const update = (): void => {
      raf = null;
      if (disposed || targets === undefined || targets.frame !== frame) return;
      const frameWidth = frame.getBoundingClientRect().width;
      const sidebarWidth = sidebarCol === null ? 0 : sidebarCol.getBoundingClientRect().width;
      preferredWidth = dragRightbarOverlayWidth(
        startWidth,
        latestX - startX,
        frameWidth,
        sidebarWidth,
      );
      apply();
    };
    const onMove = (moveEvent: PointerEvent): void => {
      if (moveEvent.pointerId !== pointerId) return;
      moveEvent.preventDefault();
      latestX = moveEvent.clientX;
      if (raf === null && typeof requestAnimationFrame === 'function') {
        raf = requestAnimationFrame(() => {
          update();
        });
      }
    };
    const cleanup = (): void => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onPointerEnd);
      handle.removeEventListener('pointercancel', onPointerEnd);
      handle.removeEventListener('lostpointercapture', onPointerEnd);
      try {
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      } catch {
        // 指针已释放时忽略。
      }
      dragCleanup = null;
    };
    const onPointerEnd = (endEvent: PointerEvent): void => {
      if (endEvent.pointerId !== pointerId || finished) return;
      finished = true;
      if (raf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf);
        raf = null;
      }
      update();
      cleanup();
      if (preferredWidth !== null) persistRightbarOverlayWidth(preferredWidth);
    };
    dragCleanup = cleanup;
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onPointerEnd);
    handle.addEventListener('pointercancel', onPointerEnd);
    handle.addEventListener('lostpointercapture', onPointerEnd);
  };

  /** 清掉 frame 上的覆盖标记与宽度属性。 */
  const clearFrame = (frame: HTMLElement): void => {
    frame.removeAttribute(OVERLAY_ATTRIBUTE);
    frame.style.removeProperty(WIDTH_VARIABLE);
  };

  /** 重新计算几何并把标记、宽度写入 frame。 */
  const apply = (): void => {
    if (disposed || targets === undefined) return;
    const { frame, sidebarCol } = targets;
    const frameWidth = frame.getBoundingClientRect().width;
    const sidebarWidth = sidebarCol === null ? 0 : sidebarCol.getBoundingClientRect().width;
    if (preferredWidth === null) preferredWidth = readHostPanelWidth(frame);
    const state = resolveRightbarOverlayState({
      frameWidth,
      sidebarWidth,
      rightbarFullscreen: frame.hasAttribute('data-rightbar-fullscreen'),
      narrow: frameWidth < RIGHTBAR_OVERLAY_NARROW_BREAKPOINT,
      storedWidth: preferredWidth,
      hostWidth: 0,
    });
    if (!state.overlayActive) {
      clearFrame(frame);
      return;
    }
    frame.setAttribute(OVERLAY_ATTRIBUTE, 'on');
    frame.style.setProperty(WIDTH_VARIABLE, `${state.width}px`);
  };

  /** 停止对当前 frame 与左侧栏的全部观察。 */
  const unbind = (): void => {
    if (targets !== undefined) clearFrame(targets.frame);
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    frameObserver?.disconnect();
    frameObserver = undefined;
    parentObserver?.disconnect();
    parentObserver = undefined;
    targets = undefined;
  };

  /** 绑定当前 frame 与左侧栏；frame 未出现时下一帧重试。 */
  const bind = (): void => {
    if (disposed) return;
    const found = locateTargets();
    if (found === undefined) {
      if (retriesLeft > 0 && typeof requestAnimationFrame === 'function') {
        retriesLeft -= 1;
        retryFrame = requestAnimationFrame(() => {
          retryFrame = null;
          bind();
        });
      }
      return;
    }
    if (targets !== undefined && targets.frame === found.frame && found.frame.isConnected) {
      return;
    }
    unbind();
    targets = found;
    resizeObserver = new ResizeObserver(() => {
      apply();
    });
    resizeObserver.observe(found.frame);
    if (found.sidebarCol !== null) resizeObserver.observe(found.sidebarCol);
    frameObserver = new MutationObserver(() => {
      apply();
    });
    frameObserver.observe(found.frame, {
      attributes: true,
      attributeFilter: ['data-rightbar-fullscreen', 'data-sidebar-drawer'],
    });
    const parent = found.frame.parentElement;
    if (parent !== null) {
      parentObserver = new MutationObserver(() => {
        if (targets !== undefined && !targets.frame.isConnected) bind();
      });
      parentObserver.observe(parent, { childList: true });
    }
    apply();
  };

  bind();
  document.addEventListener('pointerdown', onPointerDown, true);

  return () => {
    disposed = true;
    document.removeEventListener('pointerdown', onPointerDown, true);
    dragCleanup?.();
    if (retryFrame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(retryFrame);
    }
    retryFrame = null;
    unbind();
  };
}

/**
 * 挂载右侧栏悬浮覆盖，在子插件停用或卸载时自动清理。
 * @param ctx - 子插件上下文。
 */
export function installRightbarOverlay(ctx: Context): void {
  ctx.effect(() => {
    if (typeof document === 'undefined' || document.head === null) return () => undefined;
    let style = document.getElementById(RIGHTBAR_OVERLAY_STYLE_ID);
    if (style === null) {
      style = document.createElement('style');
      style.setAttribute('id', RIGHTBAR_OVERLAY_STYLE_ID);
      style.setAttribute('data-plugin-css', CSS_OWNER);
      document.head.appendChild(style);
    }
    style.textContent = RIGHTBAR_OVERLAY_CSS;
    const release = mountRightbarOverlay();
    return () => {
      release();
      style.remove();
    };
  }, 'dsh-plugin-practical-tool-bundle: rightbar overlay');
}

/** 覆盖模式宽度偏好写入本地存储，供拖拽结束时持久化。 */
export function persistRightbarOverlayWidth(width: number): void {
  if (!Number.isFinite(width) || width <= 0) return;
  writeStorage(RIGHTBAR_OVERLAY_WIDTH_KEY, String(Math.round(width)));
}
