/** 编译期由 tsdown define 替换的测试开关（`src/client/` 不引入 `@types/node` 全局类型）。 */
declare const process: {
  readonly env: {
    readonly VITEST?: string;
  };
};
