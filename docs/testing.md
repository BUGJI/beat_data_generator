# 测试策略与关键工作流

目标不是追求覆盖率数字，而是保护回归代价最高的流程与共享模块。测试框架为 Vitest（`npm test` / `npm run test:cov`），CI 会在每个 Pull Request 上执行类型检查、测试、Lint 与格式检查（`.github/workflows/ci.yml`）。

## 自动化覆盖的关键工作流

| 关键工作流 | 主要自动化测试 | 重点回归场景 |
| --- | --- | --- |
| 播放生命周期与调度 | `src/renderer/src/services/playback.test.ts`、`beatClick.test.ts`、`follow*.test.ts`、`src/renderer/src/stretch/scheduler.test.ts` | 同速重播不重复渲染、暂停后完成的异步变速不自动播放、变速失败停机与提示、节拍音调度/取消、跟随与对齐 |
| 工程加载、保存与兼容性 | `src/renderer/src/services/projectIO*.test.ts`、`src/renderer/src/schemas/project.test.ts`、`src/main/atomicFile.test.ts` | v1 夹具迁移、v2 往返与插件数据保留、未来版本拒绝、坏文件不替换当前工程、恢复快照、保存期间编辑保持 dirty、原子写入失败保留原文件 |
| 撤销 / 重做 | `src/renderer/src/services/history.test.ts`、`src/renderer/src/stores/project.test.ts` | 单步撤销/重做、手势合并、事务、空操作不记历史、重做栈清理、100 步上限、选择清理、BPM 锁/拍号恢复 |
| 时间线坐标与 beat/time 转换 | `src/renderer/src/tempo.test.ts`、`grid.test.ts`、`meter.test.ts`、`components/timeline/geometry.test.ts`、`magnet.test.ts`、`rulerFx.test.ts` | 恒定 BPM/偏移、绝对与倍数变速、段边界、非法/极端 BPM 防护、生成式往返一致性（容差见测试注释）、吸附与像素换算 |
| 插件加载、卸载与数据保留 | `src/renderer/src/plugins/mountBinder.test.ts`、`registry.test.ts`、`storage.test.ts`、`src/main/pluginDataSanitize.test.ts`、`src/shared/plugin.test.ts` | 贡献注册与卸载清理、面板关闭、重复挂载防护、插件存储待写数据在卸载时 flush、`__proto__`/预算约束、本地化文本解析、类型化轨道与 `attrs` 随工程往返 |
| 其他纯逻辑保护 | `src/shared/*.test.ts`、`src/renderer/src/utils/*.test.ts`、`src/main/jsonStore.test.ts` 等 | 设置与路径安全、剪贴板、音频裁剪、拍号/网格、主题、i18n 键位一致性等 |

在以上区域修复 bug 时，如可稳定复现，请补一个聚焦的回归测试；纯逻辑优先放在对应模块旁的小测试文件中，工程格式夹具放在 `src/renderer/src/schemas/__fixtures__/`。

## 仍需手动或 Electron 级验证的工作流

Vitest 在 happy-dom / Node 环境运行，不启动真实 Electron 窗口与音频设备。以下流程仍需人工冒烟或未来的 Electron E2E 覆盖：

- **真实音频播放**：解码不同格式音频、实际听感下的变速/保调质量、长时间播放与 seek/loop 后的漂移、预备拍与网格节拍器的听感同步；
- **Electron 外壳**：系统文件对话框（打开/保存/导出）、最近工程、菜单与全局快捷键、关机/退出流程、窗口位置恢复、自动更新检查；
- **恢复与保存的真实故障路径**：强制结束进程后的恢复提示、磁盘满/权限不足/文件被占用时保存失败且原文件仍可打开；
- **插件运行时**：真实 `main.js` 在主进程加载/卸载、权限与网络行为、设置页启用/禁用/重载与重启持久化、插件变更广播；
- **插件市场与 ZIP 安装**：真实 HTTPS 下载、摘要不匹配、压缩包路径穿越/超限、原子替换与回滚、本地 ZIP 安装回执、界面信任提示与确认流程；
- **时间线交互与渲染**：Canvas 绘制、拖拽/框选/磁吸、右键菜单、属性卡、缩放与滚动、主题/显示缩放/多语言布局；
- **音频分析与性能**：Worker 分析完成/取消与内存占用、媒体库大工程加载流畅度。

## 常用命令

```bash
npm test                    # 全部单元测试
npm test -- path/to/file   # 只跑某文件
npm run test:cov            # 覆盖率（CI 使用，阈值见 vitest.config.ts）
npm run typecheck           # 主进程 + 渲染进程类型检查
npm run lint
npm run format:check
```

## 编写回归测试的约定

- 纯逻辑保持与实际时间、DOM 与 Electron 解耦；需要外部能力时沿用现有 mock 方式；
- 对生成式/属性测试，在测试里明确写出容差与生成范围，并使用固定种子保证可重复；
- 时间相关测试避免依赖真实 `setTimeout` 长等待，优先用 `vi.useFakeTimers()` 或微任务 flush；
- 工程格式测试使用固定夹具而不是手写零散对象，并同时验证迁移后数据与保存往返。
