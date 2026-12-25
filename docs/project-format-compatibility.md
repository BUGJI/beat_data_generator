# 工程文件格式与兼容性策略

Beat Data Generator 的工程文件（`.bdg`）是用户数据，格式变更优先保证旧工程可读、未知/插件数据不被静默破坏、保存失败不覆盖唯一副本。测试夹具位于 `src/renderer/src/schemas/__fixtures__/`。

## 当前格式版本

| 版本 | 状态 | 说明 |
| --- | --- | --- |
| **v1**（旧格式，无 `version` 或 `version: 1`） | 只读兼容并自动迁移 | `markers` 使用绝对 `timeMs`，BPM 字段为 `bpm`，音频路径为 `audioPath`；打开时转换为当前 v2 文档 |
| **v2**（`version: 2`） | 当前写入格式 | 节拍坐标（`beat`）、`tracks` / `markers` / `bpmPoints` / `notes`、`beatsPerBar` / `gridDiv`、相对 `audioName` 与 `audioMd5`、`bpmLocked` |
| **未来版本**（`version` 大于当前版本或非受支持值） | 拒绝打开 | 不按 v1 猜测解析，避免把未知格式误读成空工程后在保存时覆盖原文件 |

`PROJECT_VERSION` 定义在 `src/renderer/src/schemas/project.ts`，当前为 `2`。

## v1 → v2 迁移

- 使用 `bpm`（缺失时回退 `baseBpm` / `120`）与 `offsetMs` 构建时间映射，把每个 `timeMs` 换算为 `beat`；
- 生成一个默认轨道承载旧踩点；保留 `audioMd5`（若有）与 `bpmLocked`；
- 旧绝对路径 `audioPath` 通过 `legacyAudioPath` 传给打开流程，用于音频重链回退；文档中的 `audioName` 取相对文件名或旧路径的 basename；
- `notes` 中合法条目保留，非法条目丢弃；
- 缺失名称时按音频文件名或 `untitled` 回退。

迁移在内存中完成；打开失败或迁移结果无效时不会写回原文件。

## 读取与容错策略

- 文档顶层必须包含 `app: "beat-data-generator"` 且 `markers` 存在，否则视为非本应用工程并拒绝；
- v2 采用**逐项恢复**：单个 track / marker / bpmPoint / note 校验失败时只丢弃该项，不因个别坏数据让整份工程打不开；
- 引用不存在轨道的 marker 会被丢弃；循环组配置非法时保留 marker 本身、丢弃非法 `loop`；
- 数值字段按当前数字策略修复（如 BPM 下限、网格细分归一化），数组字段缺失时回退为空数组。

## 未知字段与插件自有数据

工程格式的设计保留范围：

- **会保留**：`MarkerTrack.type`（插件类型化轨道键 `<pluginId>:<localId>`）以及 `Marker.attrs` 中的插件自定义字段（包括嵌套对象、未知键）；
- **不承诺保留**：顶层、轨道、marker、BPM 点、note 上未在 schema 中声明的未知字段；当前读取时会丢弃它们；
- 插件不要依赖往顶层或 track 上塞额外键来持久化数据，应使用 `type` + `attrs`（随工程保存）或 `api.storage`（保存在插件数据文件）。

**兼容策略**：新增字段应为可选并提供默认值，旧版本工程无需升级即可加载；删除/改名已有字段或改变语义时必须提升 `version`，并为上一版本保留迁移测试与夹具；不支持的未来版本拒绝读取，避免降级写入破坏文件。

## 保存与失败安全

- 工程写入使用同目录临时文件 + 原子替换（`src/main/atomicFile.ts`）；写入或替换失败时清理临时文件并返回失败，原有工程文件保持不变；
- 解析/迁移失败发生在打开阶段，不会触发保存；未来版本与格式错误文件会被拒绝，当前内存中的工程不被替换；
- 自动保存快照写入独立的恢复文件（`writeRecovery`），启动时可恢复；恢复快照与磁盘内容一致时自动清理；
- 保存为异步写入，期间若文档继续变化会保持 `dirty` 状态，避免把未落盘的改动误标为已保存。

## 变更格式时的检查清单

1. 提升 `PROJECT_VERSION`，在 `src/renderer/src/schemas/project.ts` 更新读取/迁移逻辑；
2. 在 `__fixtures__/` 为受支持的历史版本保留代表性夹具（确保覆盖插件轨道、`attrs`、循环组与 notes 等关键数据）；
3. 添加旧版本加载迁移、v2 往返、未知/插件数据保留、不支持版本拒绝与保存失败不覆盖原文件的回归测试；
4. 更新本文与 `CHANGELOG.md`。
