// 侧栏目录文件资源打开重定向测试：地址目标解析、目录打开计划与宿主回退路径。
import { describe, expect, it } from 'vitest';

import { parseLocalFileResourceTarget } from '../src/client/sidebar-file-tools/dir-resource-open.ts';

describe('parseLocalFileResourceTarget 地址目标解析', () => {
  it('解析本地 session 与 absolute 文件资源地址', () => {
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/s1/src/app.ts', 'mounted'),
    ).toEqual({
      sessionId: 's1',
      path: 'src/app.ts',
      remote: false,
    });
    expect(parseLocalFileResourceTarget('dsh-resource://file/absolute/D:/repo/docs', 's1')).toEqual(
      {
        sessionId: 's1',
        path: 'D:/repo/docs',
        remote: false,
      },
    );
  });

  it('跳过非文件资源与非法编码地址并标记远程 host 目标', () => {
    expect(parseLocalFileResourceTarget('https://example.com/a', 's1')).toBeUndefined();
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/%E0%A4%A/a', 's1'),
    ).toBeUndefined();
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/s1/src?host=remote-1', 's1'),
    ).toEqual({
      sessionId: 's1',
      path: 'src',
      remote: true,
    });
  });

  it('absolute 地址无回退会话时 sessionId 为 undefined', () => {
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/absolute//server/share', undefined),
    ).toEqual({
      sessionId: undefined,
      path: '//server/share',
      remote: false,
    });
  });
});
