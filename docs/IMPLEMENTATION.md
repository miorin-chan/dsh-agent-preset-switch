# 切换智能体预设的实现

为让[三个入口](../DESIGN.md)对同一次切换给出相同的影响清单，客户端负责选择和确认，宿主统一预览、复核与执行。

## 客户端入口

- `src/client/index.tsx` 在 `conversation.session.header.actions` 中以同名 `agent-preset` 项接替只读标签，
  采用 `@miorin/dsh-header-badge` 默认直接点击模式并包裹原生 `Menu`，
  左键与右键点击徽章均打开标准预设切换菜单（右键拦截浏览器原生菜单并关闭可能已打开的上下文菜单）；
  窄于 `540px` 时收起文字为 24×24 预设图标按钮。
  停用时恢复原标签。
- `src/client/commands.ts` 用 `commandUi.register` 注册唯一的 `/agent-preset-switch`。
  `popupSelect` 按需加载选项，有损选项通过原生 `confirmation` 要求勾选。
  `src/client/labels.ts` 提供八种语言的界面文案。
- `inputTriggers.registerSource` 只处理精确的 `/agent-preset-switch <preset-id>` 及其草稿恢复。
  `candidates` 返回 `[]`，无参输入交给选择器。
  带参直输与标题栏共用原生 `Modal` 确认影响。DSH 在命令成功时清空草稿。
  取消时保留失败返回值，在提交状态结束时用 `SessionInput.notify` 将提示放到输入框状态栏。
  成功重试会更新同一个位置。此实现依赖宿主先发布通知再更新输入状态，升级时应复验快速重试。

## 宿主预览与提交

`src/protocol.ts` 定义共享协议。
`src/host/index.ts` 用 `ctx.connection.fetch.register` 注册仅所有者可用的 `POST /api/dsh-agent-preset-switch`，
不注册宿主命令。

1. 预览读取 `agentPresets.compositionInventory()`，排除损坏的预设和含 `enabled: 'conditional'` 行的预设。
   比较当前和目标预设的插件行，仅当已启用的行会被移除或停用时要求确认。
   纯新增或仅改配置直接提交。
2. 宿主拒绝同一会话的并发切换。提交时复核会话空闲状态、来源预设、实际挂载模块和目标可用性，重新计算影响。
   有损切换须提交与最新影响清单一致的确认。
   选择当前预设不写事件。
3. 在 `agent.runMaintenance()` 中调用 `agentPresets.recompose()` 挂载目标预设，
   成功后追加 `agent-preset/selected` 事件，供界面和会话恢复读取。
   下一回合由 DSH 更新工具清单。

比较行时同时检查模块名和稳定的行 ID。
当前 Loader 为匿名行生成八位小写十六进制 ID，这类行按同一模块逐个匹配，优先保留已启用的副本。
显式写成相同格式的 ID 也会按匿名行处理。

## 测试

`test/command-test.mts` 来自工作区 `tools/dsh-command-test/`，副本让本仓可以独立运行测试。
更新后用 `npm test` 复验菜单、标题栏及宿主路由。
菜单测试加载已发布的 DSH 控制器，编辑器和会话由测试提供。
联动用例在确认期间改变清单，检查宿主拒绝旧确认，并让带参命令展示最新影响。

2026-12-18 在一次性 Web 配置中用 Chrome 159 复验。
浅色下直接输入并点取消，深色下用空格进入参数模式并按 Esc，两者都保留草稿和焦点，
立即重试均只提交一次，成功后没有残留取消提示。
另在 430 像素宽的视口核对影响分组，在 1440 像素宽的视口核对西语说明。

2026-12-23 在一次性 Web 配置中与 `dsh-workspace-title-badge` 同屏联调复验（浅色与深色模式、1280px 与 520px 视口）：
验证无右侧滑出按钮、悬停零位移、左右键均打开并切换标准预设切换菜单、两枚徽章之间四向跨菜单切换互斥，
以及 `520px` 窄行收拢为 24×24 预设图标按钮后左右键仍可打开菜单，控制台零报错。
