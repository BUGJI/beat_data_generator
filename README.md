# <img width="24" alt="logo" src="./build/icon.png"> Beat Data Generator

[English](README_EN.md) | **中文** | [한국어](README_KO.md)

音乐节拍踩点编辑器：在波形图上对齐歌曲节拍轴，放置踩点（beat marker）与 BPM 变速点，为节奏类应用生成节拍数据。**一次踩点，可导出到多个目标软件**（见[导出与对接目标](#导出与对接目标)）。软件交流群 [556896494](https://qm.qq.com/q/CfV8lKXsNc)

[![license](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
[![release](https://img.shields.io/github/v/release/BUGJI/beat_data_generator?include_prereleases&label=release&color=green)](https://github.com/BUGJI/beat_data_generator/releases/latest)
[![CI](https://github.com/BUGJI/beat_data_generator/actions/workflows/ci.yml/badge.svg)](https://github.com/BUGJI/beat_data_generator/actions/workflows/ci.yml)
![node](https://img.shields.io/badge/node-%E2%89%A5%2020.19-brightgreen)

<img width="820" alt="主界面" src="https://github.com/user-attachments/assets/79314d83-6f06-4afc-9e28-ccdd6d2c1f36" />

## 下载与安装

| 平台 | 安装方式 | 状态 |
| --- | --- | --- |
| **Windows**（x64） | 到 [Releases](https://github.com/BUGJI/beat_data_generator/releases/latest) 下载 `Beat-Data-Generator-<版本>-setup.exe` 运行安装 | ✅ 可用 |
| **Linux**（x64） | 到 [Releases](https://github.com/BUGJI/beat_data_generator/releases/latest) 下载 `Beat-Data-Generator-<版本>.AppImage` 或 `beat-data-generator_<版本>_amd64.deb` | ✅ 可用 |
| **macOS** | 暂无预编译包，可参考[开发](#开发)从源码运行 | 🚧 适配中 |

当前发布为**公测版**。Linux 自 0.3.5 起提供 AppImage 与 deb 安装包，macOS 支持已在计划内，欢迎试用源码版本并反馈问题。

**自动更新**：应用启动时会静默检查新版本（可在 **设置 → 常规 → 窗口与启动** 关闭），也可在 **设置 → 关于 → 检查更新** 手动检查；新版本从 GitHub Releases 获取。Linux 上仅 AppImage 支持应用内自更新，deb 安装请使用系统包管理器升级。

各版本的变更记录见 [`CHANGELOG.md`](CHANGELOG.md)。

## 功能特性

### 编辑

- **音频加载**：支持 mp3 / wav / ogg / flac / m4a / aac / opus，实时绘制波形图。
- **节拍网格**：双轴（时间轴 + 节拍轴），以拍为单位吸附放置（1 ~ 1/32 拍细分）。
- **磁吸对齐**：拖动 / 放置时自动吸附到附近踩点、播放头、便签与循环边界（需开启节拍网格）。
- **拍号**：每小节拍数可设为 1–16，影响小节标尺、小节跳转、循环默认长度、预备拍与网格节拍器重音。
- **踩点编辑**：点击添加、拖动微调、右键删除；支持按吸附步进微调、多选（Ctrl/Cmd + 点击）、全选。
- **多踩点轨道**：轨道可增删、重命名、换色、锁定与隐藏；隐藏轨道的踩点不计入播放指示灯与导出。
- **单击定位**：单击时间标尺或轨道下方空白即可跳转播放头；锁定 BPM 轨 / 踩点轨后单击轨道空白处也会定位（拖动踩点轨仍可框选）。可在设置中开启「单击空白轨道定位」，让未锁定轨道也使用该行为。
- **循环组**：单个主踩点可按“间隔拍数 × 个数”批量生成子点，并可排除指定项；单个循环组最多生成 **256** 个子点以防编辑器卡死。
- **便签**：在时间线上放置浮动便签（非模态、不抢焦点），双击编辑（Markdown）。
- **撤销 / 重做**：最多 100 步历史；支持复制 / 粘贴踩点组（含循环）。

### 分析与播放

- **音频智能分析**：载入音频后自动检测 BPM、节拍打点、找出最佳循环段落，并在播放中实时刷新 BPM、渲染梅尔频谱到可折叠的分析面板。基于 **pleco-xa**，重计算均在 Web Worker 中异步进行，每项能力可独立开关（见设置）。
- **BPM 速度轨**：可放置 BPM 点（绝对 BPM 或倍数两种模式）构建变速（tempo map）；支持锁定 BPM。
- **变速播放**：0.1–4 倍速播放；可选“变调跟随”，或保持音高的“保调变速”（默认 `signalsmith-stretch`，可回退到 `soundtouchjs`，见[变速引擎](#变速引擎)）。
- **循环试听**：Shift+拖拽标尺设置 A–B 循环区，或选中踩点后一键循环；分析面板可直接试听检测到的最佳循环段。
- **网格节拍器与预备拍**：播放时按拍发声（小节首拍重音），可选 1–4 小节预备拍；与踩点打拍音相互独立。
- **Tap Tempo**：点击 Tap 或按 T 跟着节奏打拍，自动写入基础 BPM。
- **快速定位**：点击走带时间或按 Ctrl+G，输入 `1:23.456`、`83.456` 或 `b12.3` 跳转；速度可一键复位 1×，音量支持静音。
- **打拍音**：播放经过踩点时发出打拍音，可选用自定义音频文件（默认留空则不播放）。同刻多个踩点可选“合并为一声 / 限制增益 / 保留叠加”，并支持小节首拍重音与输出保护；打拍音按音频时钟提前调度，暂停、跳转、循环与变速后不残留、不重复。
- **自动跟随**：播放时播放头越过阈值自动滚动跟随时间线；可选**平滑跟随**（缓动）、**逐拍跳进**（每 N 拍瞬时平移一次，无动画，播放头回到左侧安全区）或**整页跳进**（播放头到右侧安全区时整页平移）。普通滚轮默认滚动时间线，可在设置中改为推动播放头（FL Studio 风格）。
- **性能预设**：标准 / 轻量一键切换；轻量关闭轨道高亮、踩点光晕，把跟随切换为整页跳进，并限制同刻特效数量，播放与打拍音不受影响。时间线采用分层画布，静止时不再逐帧重绘整幅场景。

### 工程与导出

- **工程文件**：`.bdg`（JSON）保存，音频以相对路径记录并附带 MD5，重新打开时自动校验、自动重链；可设置每小节拍数（1–16）。
- **自动保存与恢复**：可配置间隔（1–60 分钟）后台自动保存；编辑期间同时写入崩溃恢复快照，启动时可一键恢复未保存工程。
- **内置导出**：时间戳列表 `.txt`（精度可调、默认按值去重，可关闭以保留重复）与 **CMX3600 EDL** `.edl`（帧率可调，默认 25 fps non-drop）。导出前会显示范围、数量与被排除的隐藏 / 插件类型轨。
- **插件化导入 / 导出**：ADOFAI、Phira、MIDI 等目标由官方插件提供，见下表。

### 扩展与外观

- **插件系统**：可扩展新的导入 / 导出格式、侧栏浮动面板、时间轴叠加层、自定义快捷键、独立预览窗口与类型化轨道；详情见 [`docs/plugin-system.md`](docs/plugin-system.md)。
- **插件市场**：内置市场可浏览、搜索、分类筛选，并一键安装 / 更新 / 卸载官方插件，也可从本地 ZIP 离线安装；安装前做 SHA-256 校验与信任提示（见[安装插件](#导出与对接目标)）。
- **主题系统**：11 套预设（6 套中性底，另附 default / midnight / forest / amber / graphite 的浓郁变体），支持按 token 自定义配色与独立强调色，实时生效。
- **外观**：可将本地图片设为应用背景（铺满 / 完整显示 / 平铺，附模糊与变暗），并调节界面缩放、字号缩放、圆角、阴影与面板不透明度。
- **简化模式**：默认开启，隐藏进阶选项与「高级」分类，只保留常用设置；可在 **设置 → 常规** 关闭。
- **网络**：代理来源可选 系统代理 / 环境变量 / 不使用，并可启用 GitHub 加速镜像，便于访问插件市场与更新。
- **其他**：多语言界面（中文 / English / 한국어）、欢迎页与最近工程、记住窗口位置、退出模式设置。

## 导出与对接目标

同一份踩点工程可以导出或对接多个目标：通用格式由编辑器内置提供，其余通过[官方插件组织](https://github.com/beat-data-generator)分发。

| 目标 | 形式 | 提供方 |
| --- | --- | --- |
| 时间戳列表 | `.txt`：每行一个浮点毫秒时间戳（默认 3 位小数，可调），跨轨道同刻默认去重、可关闭 | 内置 |
| CMX3600 EDL | `.edl`：帧率可调（默认 25 fps）、Non-Drop Frame，每个踩点生成一个 1 帧事件并带 `FROM CLIP NAME` | 内置 |
| A Dance of Fire and Ice | `.adofai` 关卡，支持双押、BPM 变速轨道与暂停补偿 | 插件 [bdg_plugin_adofai](https://github.com/beat-data-generator/bdg_plugin_adofai) |
| Phira / RPE | `.pez` 谱面，可选合并成单判定线模式，并连同音频一起打包 | 插件 [bdg_plugin_phira](https://github.com/beat-data-generator/bdg_plugin_phira) |
| 文本时间戳 / MIDI（导入） | 从文本时间戳或 MIDI 导入踩点：整数按毫秒、含小数按秒；MIDI 按音符时间新建轨道 | 插件 [bdg_plugin_import](https://github.com/beat-data-generator/bdg_plugin_import) |

**安装插件**：在 **设置 → 插件 → 插件市场** 中一键安装官方插件；也可下载插件仓库文件夹 → 放入插件目录（**设置 → 插件 → 打开插件目录**，即 `<userData>/plugins`）→ 在设置里点“重新扫描并加载”。开发模式下也会扫描项目根目录的 `plugins/`。

**想自己做插件**：[`plugins/plugin-api.d.ts`](plugins/plugin-api.d.ts) 提供带注释的类型声明，[bdg_plugin_template](https://github.com/beat-data-generator/bdg_plugin_template) 是最小可运行模板，详见 [`docs/plugin-system.md`](docs/plugin-system.md)。

## 界面

<img width="820" alt="界面运行/播放" src="https://github.com/user-attachments/assets/3adcdc2b-4c97-46b8-b394-1a5803385a90" />

<img width="820" alt="主题设置" src="https://github.com/user-attachments/assets/20f7b578-20bd-4206-b7d4-45ea80c4e7b4" />

## 使用入门

1. 启动后从“文件”菜单 **打开音频**，波形将载入时间线。
2. 在 **BPM 轨** 点击放置 BPM 点（或直接在侧栏调整基础 BPM 与偏移）来对齐节拍网格。
3. 在 **踩点轨** 上点击添加踩点（自动吸附），拖动微调位置。
4. 播放验证踩点位置，可开/关自动跟随；需要时用变速 / 保调变速试听。
5. **保存工程**（`.bdg`）以保留踩点与 BPM 数据。
6. 用内置导出（时间戳 / EDL）或已安装的插件导出到目标格式。

## 键盘快捷键

| 按键 | 功能 |
| --- | --- |
| 空格 | 播放 / 暂停 |
| Ctrl+S / Ctrl+Shift+S | 保存工程 / 另存为 |
| Ctrl+O / Ctrl+Shift+O | 打开工程 / 打开音频 |
| Ctrl+C / Ctrl+X / Ctrl+V | 复制 / 剪切 / 粘贴踩点组 |
| Ctrl+A | 全选踩点 |
| Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z | 撤销 / 重做 |
| Delete / Backspace | 删除选中对象（可撤销） |
| M | 在播放头处放置踩点 |
| T | Tap Tempo（Shift+T 重置） |
| Ctrl+G | 跳转到时间 / 小节 |
| Ctrl+Shift+↑ / Ctrl+Shift+↓ | 活动轨道上移 / 下移 |
| , / . 或 Alt+← / Alt+→ | 选中并跳到上 / 下一个踩点 |
| ← / → | 按吸附步进左右微调（选中时，多选会整体移动） |
| Esc | 关闭浮动卡 / 取消选择 |
| Home | 回到起点 |
| Ctrl+0 / Ctrl++ / Ctrl+- | 适配视图 / 放大 / 缩小时间线 |
| Ctrl+滚轮 | 缩放时间线（悬停时间线上时） |
| 滚轮 / 拖拽 | 上下 / 左右滚动时间线 |

快捷键可在 **设置 → 快捷键** 中逐项改键、恢复默认，并会自动检测冲突；插件可通过 `api.ui.registerShortcut` 注册自己的快捷键。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面框架 | Electron |
| 构建工具 | electron-vite / Vite 7 |
| 前端 | Vue 3 + TypeScript |
| 状态管理 | Pinia |
| 数据校验 | zod 4（工程文件 / 设置 schema） |
| 组件库 | reka-ui（无头组件）+ Tailwind CSS v4 |
| 图标 | @lucide/vue |
| 国际化 | vue-i18n |
| 音频变速 | signalsmith-stretch（默认）/ soundtouchjs（回退） |
| 音频智能分析 | pleco-xa（Web Worker 异步） |
| Markdown 渲染 | slimdown-js（便签 / 插件面板） |
| 波形绘制 | Canvas（自绘） |
| 自动更新 | electron-updater（GitHub Releases） |
| 插件解压 | fflate（ZIP） |
| 日志 | electron-log |

## 项目结构

```
src/
├── main/            # Electron 主进程：入口仅负责生命周期；settings / recents / lastDirs / windowState / metronome / files / windows / ipc / ipcHandle / updater / logger / i18n / network / plugins / market（registry·inventory·installer）等模块
├── preload/         # 预加载脚本（contextBridge 暴露安全 API）
├── shared/          # 主/渲染进程共享的 IPC 类型、设置 schema 与插件契约
└── renderer/        # Vue 渲染进程
    └── src/
        ├── components/   # TopBar / SideBar / TransportBar / Timeline / SettingsModal / ProjectBar / AnalysisPanel 等
        ├── stores/       # Pinia stores：project（store / queries / tracks / markers / notes / bpm / timeAlign 子模块）/ selection / transport / view / settings / ui
        ├── services/     # 业务编排：timeline / history / clipboard / playback / audioIO / projectIO / bootstrap / flash
        ├── schemas/      # zod 工程文件 schema（v1 → v2 迁移与逐项容错）
        ├── plugins/      # 插件宿主：注册表 / 事件 / 桥接 API
        ├── i18n/         # 中文、英文与韩语文案（zh / en / ko）+ locale 检测/存储助手
        ├── engine.ts     # Web Audio 播放引擎
        ├── tempo.ts      # 节拍 ↔ 时间换算与 tempo map
        ├── stretch/      # 变速引擎：signalsmith（默认）/ soundtouch（回退）+ Worker
        ├── analysis.ts   # 音频智能分析桥接（pleco-xa，Web Worker 异步）
        ├── analysis.worker.ts # 分析 Worker（BPM / 节拍 / 循环 / 频谱）
        ├── theme.ts      # 主题预设与配色 token 派生
        ├── welcome.ts    # 独立欢迎窗口脚本
        ├── ui/           # 轻量 UI 工具（toast 等）
        ├── utils/        # 通用工具（文本处理等）
        └── metrics.ts    # 绘制度量与配色
```

> 注：状态直接来自 `stores/`（Pinia），业务编排直接来自 `services/`；不再有集中转发的 `store` 桶文件。

### 国际化

- 语言的唯一数据源是 `i18n/index.ts` 导出的响应式 `locale`（`currentLocale()` 读取它），`<html lang>` 由 watcher 自动同步；业务代码不要再读 `document.documentElement.lang`。
- 语言偏好持久化在设置项 `locale`（`auto` 跟随系统 / `zh` / `en` / `ko`），主进程原生对话框与欢迎窗都据此切换；欢迎窗走轻量的 `i18n/locale.ts` + `welcomeMessages.ts`，不打包 vue-i18n。
- 新增文案时同时补 `i18n/zh.ts`、`i18n/en.ts` 与 `i18n/ko.ts`。`i18n.test.ts` 做各语言 key 对齐校验，`keys.test.ts` 校验代码里写死的 `t("...")` key 都存在——全部一致才通过测试。

## 开发

要求 **Node.js ≥ 20.19**（Vite 7 的最低要求）与 npm。

```bash
# 安装依赖
npm install

# 开发模式（热重载）
npm run dev

# 预览打包产物
npm start

# 构建（输出到 out/）
npm run build

# 打包 Windows 安装包（输出到 release/）
npm run dist:win

# 签名打包 Windows 安装包（用本地自签证书，见 docs/code-signing.md）
npm run dist:win:signed

# 打包 Linux 安装包（AppImage + deb，需在 Linux 上执行；输出到 release/）
npm run dist:linux

# 类型检查（主进程 + 渲染进程）
npm run typecheck

# 运行测试（vitest）
npm test

# 测试（监听模式）
npm run test:watch

# 测试覆盖率
npm run test:cov

# 代码检查与格式化
npm run lint
npm run lint:fix
npm run format
npm run format:check
```

测试目前覆盖纯逻辑层：节拍换算（`tempo.ts`）、工程文件解析与容错（`schemas/project.ts`）、设置修复（`shared/settings.ts`）、主题编解码（`theme.ts`）、变速引擎（`stretch/`），以及撤销/重做、复制粘贴与导出格式（`services/history.ts` / `services/clipboard.ts` / `services/projectIO.ts`）。

### 发布

推送 `v*` tag 触发 `.github/workflows/release.yml`：先在 ubuntu 上校验（typecheck / test / lint），再在 Windows 与 Linux runner 上分别打包，并发布到 GitHub Release（electron-builder 先建草稿，打包完成后自动转正，这样自动更新所需的 `latest.yml` / `latest-linux.yml` 才对外可见）。`dev` 分支的推送只做打包演练，产物在 Actions 的 Artifacts 中，不会发布。发布前需同步更新 `package.json` 的 `version`，且 tag 与之一致（例如 `v0.3.5`）。

Windows 产物在本地（`npm run dist:win:signed`）与 CI（tag 触发的 Release）两处都会用它签名，证书材料放在仓库 secrets `CSC_LINK` / `CSC_KEY_PASSWORD`；签名细节、证书位置与信任导入见 [`docs/code-signing.md`](docs/code-signing.md)。

### 运行日志

运行日志（electron-log）默认只输出到终端；如需落盘，在 **设置 → 开发者选项** 打开“记录运行日志到文件”（默认关闭）。开启后写入 `<userData>/logs/main.log`（超过 5 MB 自动轮转），主进程日志与渲染进程的 console 警告 / 错误都会汇集到此文件（Windows 通常为 `%APPDATA%\<应用名>\logs\main.log`），便于排查打包后没有 DevTools 的场景。

### 变速引擎

变速播放（保持音高）默认使用 `signalsmith-stretch`（WASM 离线渲染，音质更好）；可在 **设置 → 音频 → 播放** 切回 `soundtouchjs`。Signalsmith 渲染失败或超时会自动回退到 SoundTouch。

## 常见问题

- **日志在哪？** 见[运行日志](#运行日志)：默认不落盘，需在开发者选项里手动开启。
- **保调变速音质 / 卡顿？** 默认走 `signalsmith-stretch`；渲染失败或超时会自动回退 `soundtouchjs`，也可在 **设置 → 音频 → 播放** 固定引擎。
- **点“检查更新”没反应？** 开发模式下不支持检查更新；检查失败时可直接到 [Releases](https://github.com/BUGJI/beat_data_generator/releases/latest) 手动下载。
- **macOS / Linux 能用吗？** Linux 已提供 AppImage 与 deb 安装包；macOS 适配在计划中，欢迎先在源码模式下试用并反馈。
- **EDL 帧率是多少？** 默认 25 fps Non-Drop Frame，可在导出对话框中调整；需要其他导出格式，欢迎到 [Issues](https://github.com/BUGJI/beat_data_generator/issues) 提需求，或参考[导出与对接目标](#导出与对接目标)用插件自行实现。

## 参与贡献

开发环境、代码风格、提交与发布流程见 [`CONTRIBUTING.md`](CONTRIBUTING.md)；报 BUG / 提需求请用 [issue 模板](https://github.com/BUGJI/beat_data_generator/issues/new/choose)；插件欢迎提交到[官方插件组织](https://github.com/beat-data-generator)。

## 许可

本项目以 **GNU GPL v3** 协议发布（详见 [`LICENSE`](LICENSE)）。作者：**BUGJI**。

### 第三方组件

| 组件 | 许可 |
| --- | --- |
| Electron | MIT |
| Vue / Pinia / vue-i18n / reka-ui / zod | MIT |
| @lucide/vue | ISC |
| signalsmith-stretch | MIT |
| pleco-xa | MIT |
| slimdown-js | MIT |
| fflate（ZIP 解压） | MIT |
| electron-log / electron-updater | MIT |
| soundtouchjs（SoundTouch） | LGPL-2.1 |

以上为各依赖在 npm 上声明的许可标识；打包分发前请以各组件仓库中的 `LICENSE` 原文为准。内置打拍音素材位于 `resources/metronomes/`。

打拍音素材（Kick / Shaker / VehiclePositive）来自 7th Beat Games 的《A Dance Of Fire And Ice》，版权归原作者所有，此处仅作来源标注。
