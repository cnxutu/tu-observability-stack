# Magpie 接入 MCP Hub

先阅读 [接入公共入口](../access.md)：令牌保存、SSH 隧道、端点登记表和通用验证。

Magpie（usemagpie.ai）是本机 AI 网关与多 agent 管理应用，通过 Library 的 MCP 服务器把 HTTP MCP 提供给被勾选的 agent。本页命令基于本机实测 `magpie 0.1.6497` 的 `magpie library mcp --help`（支持 `add/set/show/off/on/rm`、`magpie library sync`、`magpie library mcp router on|off`）；升级 Magpie 后先重跑 `--help` 核对参数名与语法再按本页操作。

术语区分：Magpie 的 “MCP router / MCP hub” 是 Magpie 客户端侧的路由功能（把多个 Library 服务器合并成一个名为 `magpie` 的入口交给 agent）。它与本仓库 P0-3 的 `mcp-hub` 模块不是同一个东西，不要把两者混用。

## 前置

1. 按接入公共入口保存本机令牌文件并启动 SSH 隧道；Magpie 进程必须能访问 `127.0.0.1:18084`（Magpie 跑在 Docker 容器里时容器内 `127.0.0.1` 不是宿主隧道端点，属于未验证场景，不按本页默认路径处理）。
2. 确认 `MYSQL_MCP_TOKEN` 在 Magpie（以及它给 agent 写入的变量展开环境）中可见；不要把令牌值直接写进命令行、Library 设置或对话。

## 配置（CLI 路径）

在 Magpie Library 中添加 Streamable HTTP 服务器（名称 `mysql` 与端点登记表一致）：

~~~powershell
magpie library mcp add mysql http://127.0.0.1:18084/mcp 'header=Authorization=Bearer ${MYSQL_MCP_TOKEN}' agents=<agent1,agent2> timeout=30 call-timeout=120 --local
~~~

参数说明：`<url>` 是隧道后的本机 MCP 端点；`header=K=V` 为请求头，按 usemagpie.ai 文档 header/env 中的 `${NAME}` 会按各 agent 的变量语法展开（本机接入时需实测确认变量展开位置与由哪个进程读取）；`agents=` 限定获得该服务器的 agent；`timeout=` 是 agent 等待服务器启动的秒数，`call-timeout=` 是单次工具调用秒数；`--local` 让该服务器只留在本机，不随 Magpie 同步带到其它电脑（避免把带令牌头的配置同步出去）。

后续调整单个设置用 `magpie library mcp set mysql ...`（如换令牌变量或超时）；查看登记结果用 `magpie library mcp show mysql`，注意输出可能回显请求头，不要把完整输出贴到会话、日志或共享屏幕，也不要用它打印令牌值。

## 配置（应用 GUI 等价路径）

Magpie 应用 → Library → MCP → 添加 URL 服务器：传输类型为 Streamable HTTP / HTTP，URL 与 Authorization 请求头按上面同名字段填写；保存后在 Library 中点开该服务器确认它被勾选的 agent 与 CLI 路径一致。GUI 与 CLI 改的是同一份 Library 设置，二选一即可，不要重复添加同名服务器。

## 与 agent 配置的关系

- Magpie 会把 Library 中的服务器写入被勾选 agent 自己的 MCP 配置（例如 Codex 的 `~/.codex/config.toml`）。如果同时按 [Codex 接入](codex.md) 手工给 Codex 写了 `mysql` 条目，同一 agent 会出现重复来源；只保留一处来源，另一个关闭。
- 开启 Magpie 的 MCP router/hub 时，各 agent 只拿到一个名为 `magpie` 的入口，由 Magpie 把调用转发到 Library 服务器，工具在 agent 里显示为 `server__tool`；默认开启的 Tools on demand 会在工具较多（超过 10 个）时只暴露 `find_tools` / `call_tool`，本服务 14 个工具会触发这种形态，agent 需要先按任务检索工具再调用。这是 Magpie 侧行为，不改服务器端点，也不需要改 mcp-hub。
- agent 新装或手工改过配置后，用 `magpie library sync` 让 Magpie 重新写入。

## 验证

- `magpie library` 查看各 agent 是否从 Library 取得该服务器；`magpie library mcp show mysql` 核对其 URL 与 agent 列表（注意上面提醒，不输出完整内容）。
- 按接入公共入口做 `/healthz` 200、无/错令牌 401、正确令牌 `initialize` 与 `tools/list`（MySQL 为 14 个工具）。
- 在目标 agent 会话中确认能看到 `mysql` 工具（开启 router 时为 `find_tools` 能检索到 `execute_sql_*` / `search_objects_*`）；未实际调用工具前不要宣称端到端通过。

## 常见问题

| 现象 | 常见原因与处理 |
| --- | --- |
| agent 里看不到 mysql 工具 | 没有勾选对应 agent；或该 agent 属于 Magpie 判定“保留自身条目”的类型（不支持远程 MCP、已存在同名 `magpie` 条目等）；看 `magpie library` 的原因说明。 |
| 401 | `${MYSQL_MCP_TOKEN}` 未被 Magpie/agent 进程读到或未展开，或隧道未启动。先验证隧道与协议探针。 |
| 与 Codex 手工条目重复 | Magpie 也给 Codex 写了 `mysql` 条目；只保留一个来源，另一个移除或 `magpie library mcp off mysql` 暂停。 |

## 回退

`magpie library mcp rm mysql` 从 Library 与各 agent 移除（临时停用可 `magpie library mcp off mysql`，设置保留）；必要时 `magpie library sync`；客户端侧令牌撤销按接入公共入口。
