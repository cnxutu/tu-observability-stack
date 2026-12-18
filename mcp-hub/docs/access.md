# MCP Hub 客户端接入（公共入口）

本页是所有本地 AI 客户端接入 `mcp-hub` 的公共前置：令牌、直连端点（及备用 loopback+隧道）、工具与节点区分和通用验证。当前 150 上 `mysql` 是常驻 DBHub 服务（单容器、端口 18084、单令牌，同时承载 150 与 123 两个 MySQL 节点：14 个 source、28 个工具，客户端按工具名中的 `_150` / `_123` 后缀区分节点）。Redis 节点 150 与 123 另用上游现成镜像的 **stdio** 形态（`redis-150` / `redis-123`），无常驻容器、无 HTTP 端口与令牌：客户端经 SSH 调用 `/home/data/mcp-hub/redis/redis-mcp.sh <150|123>` 按会话拉起；该现成镜像暴露 53 个工具（含写工具），为开发环境边界，详见 [部署手册 §6.5](deployment.md#65-redis-stdio-mcp150-与-123)。

按客户端查看详细说明：

- [Codex 接入](access/codex.md)
- [Magpie 接入](access/magpie.md)
- 其他支持 Streamable HTTP 的客户端：见本页“其他 HTTP MCP 客户端”一节。

## 连接前确认

- 已按 [部署手册](deployment.md) 完成部署或迁移并通过验收；容器 `mcp-hub-mysql-1` 健康、`/healthz` 可访问；令牌只保存在服务器 `.env` 与本机受限文件。
- 模型在本地客户端运行，服务器不需要模型 API Key。认证只用共享 Bearer 令牌，不启用 OAuth，也不提供按用户身份或范围。单令牌覆盖两个节点（能查询全部 14 个 source）。
- 当前开发测试环境（150）已获准内网直连：`.env` 设置 `MYSQL_MCP_BIND_IP=192.168.1.150`、`MYSQL_MCP_ALLOWED_HOSTS=192.168.1.150`（容器内映射 `DBHUB_ALLOWED_HOSTS`），宿主机发布 `192.168.1.150:18084`；本机直接用 `http://192.168.1.150:18084/mcp`，不需要本地 SSH 隧道。模板默认仍是 loopback `127.0.0.1:18084`；未改绑的新环境使用默认 loopback + SSH 隧道，见下方“直连与备用隧道”。

## 端点登记表

| MCP 服务 | 当前环境宿主机发布 | 当前环境 MCP URL | 健康检查 | 客户端 MCP 名称 | 工具形态 |
| --- | --- | --- | --- | --- | --- |
| `mysql` | `192.168.1.150:18084`（模板默认 `127.0.0.1:18084`） | `http://192.168.1.150:18084/mcp` | `http://192.168.1.150:18084/healthz` | `mysql` | 14 个 source × 2 工具 = 28 个：`execute_sql_<db>_<node>` / `search_objects_<db>_<node>` |

节点与库（source id / 工具后缀）对照：

| 节点 | 库（`<db>_150` 或 `<db>_123`） | 示例工具 |
| --- | --- | --- |
| 150 | `b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp` | `execute_sql_b_inspection_platform_150`、`search_objects_c_iot_150` |
| 123 | `b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp` | `execute_sql_b_detect_123`、`search_objects_c_iot_123` |

同名库（`c_iot` 等）在两节点各一个 source，必须看后缀选工具；工具参数以连接后返回的 `inputSchema` 为准。新增数据库或节点时更新本表与部署手册。

## 令牌

- 服务端令牌位于目标机 `.env` 的 `MYSQL_MCP_AUTH_TOKEN`（容器内映射为 `DBHUB_AUTH_TOKEN`）。单服务单令牌，同时覆盖 150 与 123 的 14 个 source。
- 本机令牌保存到受限目录/文件（Windows ACL 仅当前用户与 SYSTEM 可读，或 0600），建议命名 `mysql.token`；不放入仓库、命令历史或聊天记录，不用普通打印命令查看内容。
- 客户端环境变量约定 `MYSQL_MCP_TOKEN`；令牌值只存在于环境变量或受保护凭据存储，不写进客户端配置文件明文。
- 轮换：服务端 DBHub 支持逗号分隔多个令牌——先在 `.env` 追加新随机令牌并仅重建 `mysql`，验证新令牌可用、旧令牌失效后再移除旧值；同步更新客户端侧令牌文件/环境变量。`/healthz` 免鉴权，不能用它判断令牌是否生效。
- 撤销：从服务端令牌列表移除并重建 `mysql`；客户端删除该 MCP 条目与本机令牌文件。

### 本机令牌获取与配置（Windows）

`MYSQL_MCP_TOKEN` 不是另一个“远端 token”，它就是把 150 上 `/home/data/mcp-hub/.env` 中的 `MYSQL_MCP_AUTH_TOKEN` 取到本机后的客户端变量名；不需要在别处另配令牌。Magpie 的 `header=Authorization=Bearer ${MYSQL_MCP_TOKEN}` 只是模板，实际请求时需要进程环境里能看到 `MYSQL_MCP_TOKEN`。

在 Windows PowerShell 中经 SSH 直读远端变量并**直接写入本机受限文件**（不打印值）：

~~~powershell
$tokenDir = Join-Path $env:USERPROFILE '.config\mcp-hub'
New-Item -ItemType Directory -Force -Path $tokenDir | Out-Null
$tokenFile = Join-Path $tokenDir 'mysql.token'
ssh -o BatchMode=yes <150的SSH别名> "sed -n 's|^MYSQL_MCP_AUTH_TOKEN=||p' /home/data/mcp-hub/.env | tr ',' '\n' | sed '/^$/d' | head -n 1" | Set-Content -LiteralPath $tokenFile -NoNewline -Encoding ascii
icacls $tokenFile /inheritance:r /grant:r "$($env:USERNAME):(R)" /grant:r "SYSTEM:(R)"
~~~

- 不要把 `Get-Content` 的返回值打印出来；不要用 `echo` / `type` 查看内容。若 `.env` 中是逗号分隔的多个轮换令牌，上面命令取第一个；客户端应改用当前分配给自己且仍有效的那个。
- 也可以直接使用仓库脚本 [scripts/prepare-mcp-token.ps1](../../scripts/prepare-mcp-token.ps1) 一次完成取令牌、写入受限文件与设置用户级环境变量（不打印令牌值）：`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prepare-mcp-token.ps1 -Service mysql -SshAlias <150的SSH别名>`。
- 只确认文件非空：`(Get-Item $tokenFile).Length`（只显示字节数，不显示值）。
- 当前 PowerShell 会话注入变量（Codex CLI / 临时启动 Magpie 用）：

~~~powershell
$env:MYSQL_MCP_TOKEN = (Get-Content -LiteralPath $tokenFile -Raw).Trim()
~~~

- 写入 Windows 用户级环境变量（Magpie / Hermes 等从桌面或独立进程启动时用；不会把值打印出来）：

~~~powershell
[Environment]::SetEnvironmentVariable(
  'MYSQL_MCP_TOKEN',
  (Get-Content -LiteralPath (Join-Path $env:USERPROFILE '.config\mcp-hub\mysql.token') -Raw).Trim(),
  'User'
)
~~~

写入用户变量后需重启 Magpie 和对应的 agent（Hermes / Codex）进程，新进程才能继承；只重启 agent 不重启 Magpie 网关时，网关侧仍可能读不到变量。只确认是否已设置可用 `[Environment]::GetEnvironmentVariable('MYSQL_MCP_TOKEN','User').Length`（返回字符数，不输出值）。

- `magpie library mcp show mysql` 显示 `"Authorization": "Bearer ${MYSQL_MCP_TOKEN}"` 属正常（保存的是模板）；若连接报缺少 token / 401，先检查 `MYSQL_MCP_TOKEN` 是否存在于 Magpie / Hermes 进程环境、值是否与 150 的 `MYSQL_MCP_AUTH_TOKEN` 一致、请求能否到达当前直连地址 `192.168.1.150:18084`（若使用默认 loopback 部署则检查隧道是否在运行）。

## 直连与备用隧道

- 当前开发测试环境直接检查（绕过系统代理，避免代理拦截内网地址）：

~~~powershell
curl.exe --noproxy '*' http://192.168.1.150:18084/healthz
~~~

  应返回 200；150 上监听应为 `192.168.1.150:18084`（`ss -ltn | grep 18084`）。不需要本地监听端口，也不需要在浏览器中打开 `/mcp`。
- 模板默认/未改绑新环境的备用方式（loopback + SSH 隧道）：150 只绑 `127.0.0.1:18084` 时另开隧道并保持运行：

~~~bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18084:127.0.0.1:18084 <150的SSH别名>
~~~

  本机检查 `curl.exe --noproxy '*' http://127.0.0.1:18084/healthz` 应返回 200；此时 MCP URL 用 `http://127.0.0.1:18084/mcp`。
- `GET /mcp` 不是健康检查：MCP 请求是带 JSON-RPC 请求体的 `POST /mcp`；浏览器直接访问 `/mcp` 得到的 4xx 属预期。

## 通用验证

连接后用正确令牌确认协议层可用：

- 无令牌或错误令牌 `POST /mcp` 返回 401；正确令牌 `initialize` 成功，`tools/list` 返回 28 个工具。
- 工具 id 覆盖两节点各 7 库：150 的 `_150`（`b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp`）与 123 的 `_123`（`b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp`），每个库都有 `execute_sql_` 与 `search_objects_` 两个工具。
- 150：`execute_sql_b_inspection_platform_150` 执行 `SELECT 1` 与受限聚合查询，只输出计数/截断结果，不输出业务原文；提交 DDL/DML 应返回只读拒绝（如 `READONLY_VIOLATION`）。
- 123：`execute_sql_b_detect_123` 同样验证 `SELECT 1` 成功与写入拒绝，证明 150 容器到 123 MySQL 的只读链路正常。
- 节点区分示例：查 `c_iot` 时明确使用 `execute_sql_c_iot_150`（150 的库）或 `execute_sql_c_iot_123`（123 的库），不要省略后缀。
- 客户端验证以其自身工具/会话检查为准，见各客户端文档；未实际调用工具前不要宣称客户端已完成端到端调用。

## Redis stdio 接入（redis-150 / redis-123）

- 不经过 HTTP/隧道，没有令牌与端口：客户端用 SSH 以 stdio 启动 `ssh -T <150 的 SSH 别名> /home/data/mcp-hub/redis/redis-mcp.sh <150|123>`，MCP JSON-RPC 走标准输入输出；每个客户端会话会临时启动一个 `docker run --rm -i` 容器，退出即销毁。
- 工具清单：53 个（`get`/`hget`/`hgetall`/`lrange`/`scan_keys`/`dbsize`/`info` 等，也含 `set`/`del`/`expire`/`rename` 等写工具）；无只读白名单，开发环境接受。`redis-123` 只连 123 的 db0（123 的 db1 是 b-detect 键，未接入）；`redis-150` 连 150 的 db0。
- 本地验收（协议层）：可用本机 Python 启动 `ssh -T ... redis-mcp.sh 150` 子进程，依次发送 `initialize`、`notifications/initialized`、`tools/list`、`tools/call dbsize`，应返回 `Redis MCP Server`、53 个工具与 150 db0 键数；`123` 同理返回 123 db0 键数。客户端接入实测走 Magpie 路线（见 [Magpie 接入](access/magpie.md) 的 `magpie library mcp add ... --local -- ssh.exe ...`）：router 开启时 Codex 经 `[mcp_servers.magpie] url=http://127.0.0.1:3425/mcp/magpie/hub/codex` 看到 `redis-150__dbsize` 等带前缀工具；直连 stdio 条目写法见 [Codex 接入](access/codex.md)（备选）。

## 其他 HTTP MCP 客户端

传输类型选 Streamable HTTP，当前环境 URL 为 `http://192.168.1.150:18084/mcp`（默认 loopback 部署经隧道时用 `http://127.0.0.1:18084/mcp`），请求头 `Authorization: Bearer <token>`；不启用 OAuth。只添加一个 MCP 条目（服务名 `mysql`），两个节点通过工具名后缀区分。若客户端只能把令牌明文存进配置文件，先评估本机文件权限与同步范围，优先选择支持环境变量或受保护凭据存储的客户端；确认可行后再添加。

## 常见问题

| 现象 | 常见原因与处理 |
| --- | --- |
| 连接被拒绝 / 超时 | 当前环境先核对 `http://192.168.1.150:18084/healthz` 与 150 监听/防火墙；若使用默认 loopback 部署，检查 SSH 隧道。系统代理可能拦截内网或 loopback，用 `--noproxy '*'`。 |
| 401 | 令牌错误、未注入实际发起连接的进程，或客户端写的变量名不是 `MYSQL_MCP_TOKEN`。 |
| 150 的 source 正常、123 的 source 报 Access denied 或查询失败 | 123 MySQL 账号来源地址与 150 出网 NAT 源 `192.168.1.150` 不一致，或 123 的 3306 不可达、`MYSQL_MCP_DB_123_HOST` 写错；按部署手册第 6 节只读核实，不要放宽授权为 `%`。 |
| 看到 `c_iot` 分不清哪个节点 | 工具名必须带 `_150` 或 `_123` 后缀；`_150` 是 150 的库，`_123` 是 123 的库。 |
| 工具数量与预期不符 | `tools/list` 应返回 28 个；若数量不符检查 `mysql/config/dbhub.toml` 的 source 数量与对应 tools 是否成对，确认 150 上拷的是新的合并配置。 |
| 客户端只看到 `magpie` 入口 | Magpie 开启了 MCP router/hub，由它转发 Library 中的服务器；这是 Magpie 的客户端行为，与本仓库 `mcp-hub` 模块不是同一概念，见 [Magpie 接入](access/magpie.md)。 |
