# 切换智能体预设

[English](README.md)

在当前会话里切换智能体预设，下一回合就能使用新预设。
仅限 DSH 桌面版或 Web 版的所有者使用。
请等当前回合和上下文压缩结束后再切换。

## 切换预设

- 在会话标题栏悬停或聚焦预设名，点击旁边的箭头选择目标预设。
- 运行 `/agent-preset-switch` 打开预设列表。
  中文界面输入 `/预设` 也能搜到同一条「切换智能体预设」命令。
- 已知预设 ID 时，单独输入 `/agent-preset-switch <preset-id>`，例如 `/agent-preset-switch standard`。

只有当新预设会移除或停用已启用的插件行时，才需要核对变更并确认。
通过斜杠菜单选择时，请勾选确认框。从标题栏选择或直接输入 ID 时，请在弹窗中确认。
只新增插件行时直接切换。

损坏的预设和包含条件启用行的预设不支持切换。历史回合保留原样。
切换不会自动停止或迁移被移除插件所管理的目标、计划、后台任务、终端或子智能体。

**发送前请检查旧草稿。** 旧命令拼写已停用，草稿不会自动迁移。
请先改用新命令，以免整行作为普通消息发出。

## 从源码安装

`@miorin/dsh-agent-preset-switch` 需要 DeepSeek Harness `>=0.3.0-rc.4 <0.3.1-0`。
在源码目录运行 `pnpm install --frozen-lockfile`，然后从 **插件 → 添加插件** 选择该目录。

## 旧版界面截图

**标题栏菜单**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png">
<img width="275" alt="旧版标题栏预设切换菜单" src="docs/assets/screenshots/entry-light.png"> </picture>

**切换确认**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="339" alt="旧版切换智能体预设的确认框列出将移除和新增的插件行" src="docs/assets/screenshots/main-light.png"> </picture>

[项目文档](docs/README.md)
