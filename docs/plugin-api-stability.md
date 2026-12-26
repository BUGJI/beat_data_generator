# 插件 API 稳定性与弃用策略

本文说明 Beat Data Generator 面向插件作者的接口稳定性约定，以及 API 如何晋升、弃用、移除和公告破坏性变更。配套文档：[插件系统](./plugin-system.md) · [插件 API 参考](./plugin-api.md) · [插件信任模型](./plugin-trust.md)。

当前契约版本为 `PLUGIN_API_VERSION = 2`（见 `src/shared/plugin.ts` 与 `plugins/plugin-api.d.ts`）。

## 稳定性等级

| 等级 | 含义 | 兼容承诺 | 典型范围 |
| --- | --- | --- | --- |
| **Stable** | 面向正常插件开发的正式接口 | 在同一插件 API 版本内保持兼容；破坏性变更必须走下方弃用/迁移流程，并提升 `apiVersion` | `manifest.json` 文档化字段、`renderer.js` / `main.js` 入口约定、`docs/plugin-api.md` 与 `plugins/plugin-api.d.ts` 中记录的 `PluginApi` 成员 |
| **Experimental** | 可供探索和高级集成使用，但形态未定 | 可能在任何版本中调整；变更会在更新日志中说明，但不保证提供旧行为或迁移垫片 | 文档或类型声明中明确标注为 Experimental 的接口 |
| **Internal** | 宿主实现细节，不属于插件 API | 不提供兼容保证；可随时重构、重命名或移除 | 未出现在 `plugin-api.d.ts` / `docs/plugin-api.md` 的宿主状态、DOM 结构与 CSS 类名、内部模块路径、IPC 通道名、磁盘存储布局、Pinia store、Electron 内部对象等 |

- **未标注 Experimental 的公开接口默认按 Stable 对待**；但只有上表 Stable 范围内的内容享有兼容承诺。
- 插件调用官方 API 之外的宿主/运行时能力（例如直接访问 DOM、Pinia、内部 IPC、Node/Electron 对象）**不会被禁止**，但属于下文的“Internal 集成”，风险由插件自行承担。
- `manifest.json` 中未知的额外字段当前允许存在，不会导致插件被拒绝；但宿主只保证文档化字段的行为。

## 晋升、弃用与移除

### Experimental → Stable

一个接口从 Experimental 晋升为 Stable 前，至少应满足：

1. 在 `plugins/plugin-api.d.ts` 与 `docs/plugin-api.md` 中有完整类型和说明；
2. 有对应的自动化回归测试；
3. 已在实际插件中试用，接口命名与生命周期清理方式稳定；
4. 在更新日志的「插件兼容性」小节中记录晋升。

### 弃用（Deprecation）

- 在 `plugins/plugin-api.d.ts` 中用 `@deprecated` 标注，并在文档中给出替代方案和迁移示例；
- 运行时在可行时输出一次性的弃用警告（带插件 id 与替代建议）；
- 被弃用接口至少保留到**下一个插件 API 版本**（通常至少一个 minor 发布周期），期间继续可用；
- 在更新日志的「插件兼容性」小节记录弃用项与迁移路径。

### 移除（Removal）

- 只在提升 `PLUGIN_API_VERSION` 时移除 Stable 接口；流程沿用 [`plugin-api-v2.md`](./plugin-api-v2.md) 的版本协商：旧接口先弃用并保留兼容垫片，确认生态完成迁移后再在新 `apiVersion` 中删除；
- 移除后拒绝加载声明了不兼容旧/新版本组合的插件，在设置页列出并说明原因；
- 同步更新 `plugins/plugin-api.d.ts`、`docs/plugin-api.md`、示例插件与迁移指南。

## 破坏性变更如何公告

任何影响 Stable / Experimental 接口的破坏性变更都必须：

1. 在 `CHANGELOG.md` 对应版本下增加 **`### 插件兼容性`** 小节（见下方模板）；
2. 在 GitHub Releases 的发布说明中同步该小节；
3. 若需要插件改动，提升 `PLUGIN_API_VERSION` 或明确给出宿主兼容垫片的存续周期；
4. 更新本文、`plugin-api.md`、`plugin-api-v2.md` 与 `plugins/plugin-api.d.ts`；
5. 在受影响接口的文档中写明迁移步骤（旧写法 → 新写法）。

### 更新日志记录模板

```md
### 插件兼容性

- 新增：
- 变更：
- 弃用（替代方案）：
- 移除（自 API vN 起）：
- 需要插件作者处理：
```

没有插件接口变化时可以省略该小节；发布流程中由维护者检查（见 [`CONTRIBUTING.md`](../CONTRIBUTING.md)）。

## 使用未文档化 / Internal 能力的预期

- 插件**可以**依赖官方 API 之外的宿主/运行时能力，项目不会因此限制或禁止插件；
- 这类集成不受 Stable 兼容承诺保护，可能因宿主升级、重构或依赖升级而失效，且不会被视为破坏性变更；
- 插件应自行承担测试责任（固定宿主版本矩阵、CI 冒烟、在 README 中注明依赖的宿主版本/内部行为）；
- 如果某个 Internal 能力被多个插件反复使用，可以提出将其评估并晋升为 Experimental，再按上述流程演进为 Stable。

## 与安全边界的关系

API 稳定性不等于安全隔离。插件默认以宿主进程权限运行，完整说明见 [`plugin-trust.md`](./plugin-trust.md)。
