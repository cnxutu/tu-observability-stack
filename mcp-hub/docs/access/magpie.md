# Magpie 接入 MCP Hub

先阅读 [接入公共入口](../access.md)：令牌保存、直连端点（及备用隧道）、端点登记表、节点后缀和通用验证。

Magpie（usemagpie.ai）是本机 AI 网关与多 agent 管理应用，通过 Library 的 MCP 服务器把 HTTP MCP 提供给被勾选的 agent。本页命令基于本机实测 `magpie 0.1.6497` 的 `magpie library mcp --help`（支持 `add/set/show/off/on/rm`、`magpie library sync`、`magpie library mcp router on|off`）；升级 Magpie 后先重跑 `--help` 核对参数名与语法再按本页操作。Library 支持两类服务器：URL（HTTP，如 `mysql`）与命令（stdio，如 `redis-150`/`redis-123`，命令本身放在 `--` 之后）。

术语区分：Magpie 的 “MCP router / MCP hub” 是 Magpie 客户端侧的路由功能（把多个 Library 服务器合并成一个名为 `magpie` 的入口交给 agent）。它与本仓库 P0-3 的 `mcp-hub` 模块不是同一个东西，不要把两者混用。

## 前置

1. 按接入公共入口保存本机令牌文件（`mysql.token`）；Magpie 进程必须能访问当前直连端点 `http://192.168.1.150:18084/mcp`（默认 loopback 部署则另起 SSH 隧道并访问 `127.0.0.1:18084`）。
2. 确认 `MYSQL_MCP_TOKEN` 在 Magpie（以及它给 agent 写入的变量展开环境）中可见；不要把令牌值直接写进命令行、Library 设置或对话。

## 配置（CLI 路径）

在 Magpie Library 中添加一个 Streamable HTTP 服务器（名称 `mysql` 与端点登记表一致）。PowerShell 中用单引号包住 header 参数，让 `${MYSQL_MCP_TOKEN}` 保持字面量交给 Magpie 展开：

~~~powershell
magpie library mcp add mysql http://192.168.1.150:18084/mcp 'header=Authorization=Bearer ${MYSQL_MCP_TOKEN}' agents=codex timeout=30 call-timeout=120 --local
~~~

参数说明：`<url>` 是当前环境的 150 直连 MCP 端点（默认 loopback 部署用隧道后的 `http://127.0.0.1:18084/mcp`）；`header=K=V` 为请求头，按 usemagpie.ai 文档 header/env 中的 `${NAME}` 会按各 agent 的变量语法展开（本机接入时需实测确认变量展开位置与由哪个进程读取）；`agents=` 限定获得该服务器的 agent（写真实 agent 名，如 `codex`、`hermes`，不要照抄占位符 `<agent1,agent2>`，未知名字会报 `unknown agent`）；`timeout=` 是 agent 等待服务器启动的秒数，`call-timeout=` 是单次工具调用秒数；`--local` 让服务器只留在本机，不随 Magpie 同步带到其它电脑（避免把带令牌头的配置同步出去）。

Magpie 报缺少 token / 401 时：`magpie library mcp show mysql` 只显示 `${MYSQL_MCP_TOKEN}` 模板，不会显示真实值；按 [接入公共入口的“本机令牌获取与配置（Windows）”](access.md#本机令牌获取与配置windows) 从 150 的 `/home/data/mcp-hub/.env`（`MYSQL_MCP_AUTH_TOKEN`）取到本机 `mysql.token`，并把 `MYSQL_MCP_TOKEN` 写入当前会话或用户级环境变量，重启 Magpie 与对应 agent 后重试。

Windows 环境注意（PowerShell / cmd.exe 引号不同）：

- PowerShell：header 参数用单引号包住（如上）；不要改成双引号，避免 PowerShell 提前把 `${MYSQL_MCP_TOKEN}` 展开为空。
- cmd.exe：单引号不是引号，`'header=Authorization=Bearer ${MYSQL_MCP_TOKEN}'` 会被拆成多个参数并报 `magpie: a server by URL takes nothing after it`；改用双引号包住整个 header 参数（cmd 不会展开 `${...}`）：

~~~bat
magpie library mcp add mysql http://192.168.1.150:18084/mcp "header=Authorization=Bearer ${MYSQL_MCP_TOKEN}" agents=hermes timeout=30 call-timeout=120 --local
~~~

Redis（stdio 命令服务器，无常驻服务/端口/令牌）在 Library 中添加两个命令服务器（`--` 之后是完整命令与参数；`agents=codex` 按需替换为真实 agent）：

~~~powershell
magpie library mcp add redis-150 agents=codex timeout=30 call-timeout=120 --local -- C:/Windows/System32/OpenSSH/ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 company-test-01 /home/data/mcp-hub/redis/redis-mcp.sh 150
magpie library mcp add redis-123 agents=codex timeout=30 call-timeout=120 --local -- C:/Windows/System32/OpenSSH/ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 company-test-01 /home/data/mcp-hub/redis/redis-mcp.sh 123
~~~

加完或改动 router 开关后重启 Magpie（退出托盘/应用再打开）：网关进程只在启动时加载 Library 服务器列表，不重启会看到 Codex 已列出工具但调用时报 `404 magpie gives Codex no server called redis-150`。`magpie library mcp show redis-150` 可核对保存的 `transport: "stdio"`、`command` 与 `args` 数组。

后续调整设置用 `magpie library mcp set mysql ...`（如换令牌变量或超时）；查看登记结果用 `magpie library mcp show mysql`，注意输出可能回显请求头，不要把完整输出贴到会话、日志或共享屏幕，也不要用它打印令牌值。若 Library 中已有旧条目 `mysql-150`、`mysql-123` 或旧名称 `mysql`，先核对后用 `magpie library mcp rm <旧名称>` 移除，再按上面单个 `mysql` 重建（旧双服务的 18085 已不存在）。

## 配置（应用 GUI 等价路径）

Magpie 应用 → Library → MCP → 添加 URL 服务器：传输类型为 Streamable HTTP / HTTP，名称 `mysql`、URL `http://192.168.1.150:18084/mcp`（默认 loopback 部署经隧道时用 `http://127.0.0.1:18084/mcp`），Authorization 请求头按上面同名字段填写；保存后在 Library 中点开 `mysql` 确认被勾选的 agent 一致。GUI 与 CLI 改的是同一份 Library 设置，二选一即可，不要重复添加同名服务器。

## 与 agent 配置的关系

- Magpie 会把 Library 中的服务器写入被勾选 agent 自己的 MCP 配置（例如 Codex 的 `~/.codex/config.toml`）。如果同时按 [Codex 接入](codex.md) 手工给 Codex 写了同名条目，同一 agent 会出现重复来源；只保留一处来源，另一个关闭。
- Redis 的两个 stdio 服务器（`redis-150` / `redis-123`）已按上面的命令实测可用：Magpie 负责执行 `ssh.exe ... redis-mcp.sh <node>` 并在需要时拉起；`magpie library mcp show redis-150` 显示 `transport: stdio` 与 `command/args`。
- 开启 Magpie 的 MCP router/hub 时，各 agent 只拿到一个名为 `magpie` 的入口，由 Magpie 把调用转发到 Library 服务器，工具在 agent 里显示为 `server__tool`（如 `mysql__execute_sql_b_inspection_platform_150`、`mysql__execute_sql_b_detect_123`、`redis-150__dbsize`）；默认开启的 Tools on demand 会在工具较多时只暴露 `find_tools` / `call_tool`，agent 需要先按任务检索工具再调用。router 开启时 Codex 的 `config.toml` 只有 `[mcp_servers.magpie] url = "http://127.0.0.1:3425/mcp/magpie/hub/codex"` 一条；关闭 router 时 Magpie 为每个服务器写单独的 `[mcp_servers.<name>] url = "http://127.0.0.1:3425/mcp/run/<name>"`（redis 也是通过 Magpie 网关转发，不是 Codex 直连 stdio）。切换 router 后旧会话持有的 `/mcp/run/<name>` 连接会失效，需重开 Codex 会话。
- agent 新装或手工改过配置后，用 `magpie library sync` 让 Magpie 重新写入；重启 Codex 的 MCP 宿主用 `codex.cmd app-server daemon restart`。

## 验证

- `magpie library` 查看各 agent 是否从 Library 取得 `mysql`；`magpie library mcp show mysql` 核对 URL 与 agent 列表（注意上面提醒，不输出完整内容）。
- 按接入公共入口做 `/healthz` 200、匿名/错误令牌 401、正确令牌 `initialize` 与 `tools/list`（28 个工具，含 `_150` 与 `_123` 两组 id）。
- 在目标 agent 会话中确认能看到 `mysql` 下的 `_150` 与 `_123` 工具（开启 router 时为 `mysql__execute_sql_<db>_150` 等；或 `find_tools` 能检索到两节点工具）以及 `redis-150__dbsize` 等；未实际调用工具前不要宣称端到端通过。
- 网关层可用 `POST http://127.0.0.1:3425/mcp/magpie/hub/<agent>` 做 `initialize` → `notifications/initialized` → `tools/list` → `tools/call redis-150__dbsize`（实测 200，返回 150 db0 键数）；也可以用 `magpie library mcp show redis-150` 核对 stdio 配置。

## 常见问题

| 现象 | 常见原因与处理 |
| --- | --- |
| agent 里看不到 `mysql` | 没有勾选对应 agent；或该 agent 属于 Magpie 判定“保留自身条目”的类型；或仍残留旧 `mysql-150`/`mysql-123` 条目未改为单 `mysql`；看 `magpie library` 的原因说明。 |
| 401 | `MYSQL_MCP_TOKEN` 未被 Magpie/agent 进程读到或未展开，或请求无法到达 `192.168.1.150:18084`（默认 loopback 部署则检查隧道），或用了旧节点令牌变量（当前只有单一 `MYSQL_MCP_TOKEN`）。 |
| 150 的 source 正常、123 的 source 报 Access denied / 查询失败 | 150 MySQL 正常但 123 失败时，检查 123 MySQL 账号来源与 150 出网 IP、123 的 3306 是否可达（见部署手册第 6 节）。 |
| 与 Codex 手工条目重复 | Magpie 也给 Codex 写了 `mysql` 条目；只保留一个来源，另一个移除或 `magpie library mcp off mysql` 暂停。 |
| Codex 看到工具但调用报 `404 magpie gives Codex no server called redis-150` | Magpie 网关未加载新加/改过的 Library 条目，或刚切换过 router：重启 Magpie（退出托盘/应用再打开），再重开 Codex 会话（旧会话仍指向失效的 `/mcp/run/redis-150`）。 |
| `magpie library mcp add` 报 `unknown agent "<agent1>"` | `agents=` 写了占位符；换成真实 agent 名（如 `codex` 或 `hermes`）。 |
| `magpie library mcp add` 报 `magpie: a server by URL takes nothing after it` | 在 cmd.exe 中用了 PowerShell 的单引号包 header 参数，被拆成多个参数；改用双引号包住整个 `header=...` 参数，或改用 PowerShell。 |

## 回退

`magpie library mcp rm mysql`、`magpie library mcp rm redis-150`、`magpie library mcp rm redis-123` 从 Library 与各 agent 移除（临时停用可 `magpie library mcp off <name>`，设置保留）；必要时 `magpie library sync`；客户端侧令牌撤销按接入公共入口。
