// 右侧栏悬浮覆盖纯计算测试：宽度偏好解析、几何状态与边界夹取。
import { describe, expect, it } from 'vitest';

import {
  clampRightbarOverlayWidth,
  dragRightbarOverlayWidth,
  parseRightbarOverlayWidth,
  resolveRightbarOverlayState,
} from '../src/client/rightbar-overlay.ts';

const ACTIVE_BASE = {
  frameWidth: 1000,
  sidebarWidth: 280,
  rightbarFullscreen: false,
  narrow: false,
  storedWidth: null,
  hostWidth: 0,
} as const;

describe('右侧栏悬浮覆盖宽度状态', () => {
  it('按已保存宽度、宿主面板宽度与框架宽度 45% 的优先级取偏好宽度', () => {
    expect(
      resolveRightbarOverlayState({ ...ACTIVE_BASE, storedWidth: 640, hostWidth: 500 }),
    ).toEqual({
      overlayActive: true,
      preferredWidth: 640,
      width: 640,
      maxWidth: 720,
      lowerBound: 300,
    });
    expect(resolveRightbarOverlayState({ ...ACTIVE_BASE, hostWidth: 576 })).toEqual({
      overlayActive: true,
      preferredWidth: 576,
      width: 576,
      maxWidth: 720,
      lowerBound: 300,
    });
    expect(resolveRightbarOverlayState(ACTIVE_BASE)).toEqual({
      overlayActive: true,
      preferredWidth: 450,
      width: 450,
      maxWidth: 720,
      lowerBound: 300,
    });
  });

  it('把宽度夹在最小宽度与框架宽度减左侧栏宽度之间', () => {
    expect(resolveRightbarOverlayState({ ...ACTIVE_BASE, storedWidth: 1200 }).width).toBe(720);
    expect(resolveRightbarOverlayState({ ...ACTIVE_BASE, storedWidth: 120 }).width).toBe(300);
    const tight = resolveRightbarOverlayState({
      ...ACTIVE_BASE,
      frameWidth: 900,
      sidebarWidth: 700,
      storedWidth: 500,
    });
    expect(tight).toEqual({
      overlayActive: true,
      preferredWidth: 500,
      width: 200,
      maxWidth: 200,
      lowerBound: 200,
    });
    const hiddenSidebar = resolveRightbarOverlayState({
      ...ACTIVE_BASE,
      sidebarWidth: 0,
      storedWidth: 9999,
    });
    expect(hiddenSidebar.maxWidth).toBe(1000);
    expect(hiddenSidebar.width).toBe(1000);
  });

  it('宿主全屏、窄屏与无框架宽度时不启用覆盖', () => {
    expect(
      resolveRightbarOverlayState({ ...ACTIVE_BASE, rightbarFullscreen: true }).overlayActive,
    ).toBe(false);
    expect(resolveRightbarOverlayState({ ...ACTIVE_BASE, narrow: true }).overlayActive).toBe(false);
    const zeroFrame = resolveRightbarOverlayState({
      ...ACTIVE_BASE,
      frameWidth: 0,
      sidebarWidth: 0,
    });
    expect(zeroFrame.overlayActive).toBe(false);
    expect(zeroFrame.width).toBe(0);
  });

  it('解析本地宽度偏好忽略空串、非数字、零与负数', () => {
    expect(parseRightbarOverlayWidth(null)).toBeNull();
    expect(parseRightbarOverlayWidth(undefined)).toBeNull();
    expect(parseRightbarOverlayWidth('')).toBeNull();
    expect(parseRightbarOverlayWidth('   ')).toBeNull();
    expect(parseRightbarOverlayWidth('abc')).toBeNull();
    expect(parseRightbarOverlayWidth('Infinity')).toBeNull();
    expect(parseRightbarOverlayWidth('0')).toBeNull();
    expect(parseRightbarOverlayWidth('-5')).toBeNull();
    expect(parseRightbarOverlayWidth(' 640 ')).toBe(640);
    expect(parseRightbarOverlayWidth('640.4')).toBe(640.4);
  });

  it('拖拽按指针增量计算并夹在边界内', () => {
    expect(dragRightbarOverlayWidth(600, -100, 1000, 280)).toBe(700);
    expect(dragRightbarOverlayWidth(600, 150, 1000, 280)).toBe(450);
    expect(dragRightbarOverlayWidth(700, -600, 1000, 280)).toBe(720);
    expect(dragRightbarOverlayWidth(350, 400, 1000, 100)).toBe(300);
    expect(dragRightbarOverlayWidth(600, Number.NaN, 1000, 280)).toBe(600);
    expect(dragRightbarOverlayWidth(Number.NaN, -100, 1000, 280)).toBe(400);
    expect(dragRightbarOverlayWidth(Number.NaN, Number.NaN, 1000, 280)).toBe(300);
    expect(clampRightbarOverlayWidth(Number.NaN, 1000, 280)).toBe(300);
  });
});

describe('左侧栏边界与拖拽约束', () => {
  it('左侧栏展开、窄轨与隐藏时最大宽度随左侧栏宽度变化', () => {
    expect(clampRightbarOverlayWidth(2000, 1280, 56)).toBe(1224);
    expect(clampRightbarOverlayWidth(1200, 1280, 280)).toBe(1000);
    expect(clampRightbarOverlayWidth(2000, 1280, 0)).toBe(1280);
    expect(clampRightbarOverlayWidth(1200, 1280, 0)).toBe(1200);
  });

  it('左侧栏变宽后已保存宽度即时收缩，不越过左侧栏', () => {
    const before = resolveRightbarOverlayState({
      frameWidth: 1280,
      sidebarWidth: 264,
      rightbarFullscreen: false,
      narrow: false,
      storedWidth: 1000,
      hostWidth: 0,
    });
    expect(before.maxWidth).toBe(1016);
    expect(before.width).toBe(1000);
    const after = resolveRightbarOverlayState({
      frameWidth: 1280,
      sidebarWidth: 420,
      rightbarFullscreen: false,
      narrow: false,
      storedWidth: 1000,
      hostWidth: 0,
    });
    expect(after.maxWidth).toBe(860);
    expect(after.width).toBe(860);
  });

  it('可用宽度不足 300px 时按下限收缩到可用宽度', () => {
    const tight = resolveRightbarOverlayState({
      frameWidth: 1000,
      sidebarWidth: 900,
      rightbarFullscreen: false,
      narrow: false,
      storedWidth: 600,
      hostWidth: 0,
    });
    expect(tight.maxWidth).toBe(100);
    expect(tight.lowerBound).toBe(100);
    expect(tight.width).toBe(100);
  });

  it('拖拽在左侧栏边界与最小宽度处停止', () => {
    expect(dragRightbarOverlayWidth(800, -400, 1280, 280)).toBe(1000);
    expect(dragRightbarOverlayWidth(800, 600, 1280, 280)).toBe(300);
  });
});
