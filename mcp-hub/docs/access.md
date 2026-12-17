# MCP Hub 客户端接入（公共入口）

本页是所有本地 AI 客户端接入 mcp-hub 的公共前置：令牌、SSH 隧道、端点与工具、客户端分类和通用验证。按客户端查看详细说明：

- [Codex 接入](access/codex.md)
- [Magpie 接入](access/magpie.md)
- 其他支持 Streamable HTTP 的客户端：见本页“其他 HTTP MCP 客户端”一节。

## 连接前确认

- 已按 [部署手册](deployment.md) 完成部署或迁移并通过验收；容器健康、`/healthz` 可访问；令牌只保存在服务器 `.env` 与本机受限文件。
- 模型在本地客户端运行，服务器不需要模型 API Key。认证只用共享 Bearer 令牌，不启用 OAuth，也不提供按用户身份或范围。
- 服务默认只发布宿主机 loopback。隧道目的地址写远端 `127.0.0.1`；若将来获准改绑服务器内网 IP，隧道目的地址必须改为该内网 IP，并同步配置 `DBHUB_ALLOWED_HOSTS`。

## 端点登记表

| MCP 服务 | 宿主机发布 | 本机隧道后 MCP URL | 健康检查 | 客户端 MCP 名称 | 工具形态 |
| --- | --- | --- | --- | --- | --- |
| `mysql` | `127.0.0.1:18084` | `http://127.0.0.1:18084/mcp` | `http://127.0.0.1:18084/healthz` | `mysql` | 7 个库各 `execute_sql_<id>` / `search_objects_<id>`，共 14 个 |

新增服务时更新本表；客户端文档引用本表，不重复粘贴端口。未部署核实过的预留端口不要写进本表。

## 令牌

- 服务端令牌位于目标机 `.env` 的 `<SERVICE>_MCP_AUTH_TOKEN`（MySQL 为 `MYSQL_MCP_AUTH_TOKEN`）。每服务独立令牌，不共用。
- 本机令牌保存到受限目录/文件（Windows ACL 仅当前用户与 SYSTEM 可读，或 0600），不放入仓库、命令历史或聊天记录，不用普通打印命令查看内容。
- 客户端环境变量约定 `<SERVICE>_MCP_TOKEN`（当前 `MYSQL_MCP_TOKEN`）；令牌值只存在于环境变量或受保护凭据存储，不写进客户端配置文件明文。
- 轮换：服务端 DBHub 支持逗号分隔多个令牌——先在 `.env` 追加新随机令牌并仅重建对应服务，验证新令牌可用、旧令牌失效后再移除旧值；同步更新客户端侧令牌文件/环境变量。`/healthz` 免鉴权，不能用它判断令牌是否生效。
- 撤销：从服务端令牌列表移除并重建对应服务；客户端删除该 MCP 条目与本机令牌文件。

## SSH 隧道

- 在另一个终端启动并保持运行（目标 `mysql` 为例；其它服务按端点表替换本地与远端端口）：

~~~bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18084:127.0.0.1:18084 <SSH别名>
~~~

- 本机检查（绕过系统代理，代理可能劫持 loopback）：

~~~powershell
curl.exe --noproxy '*' http://127.0.0.1:18084/healthz
~~~

  应返回 200；没有隧道时该本机端口应连不上，这也证明服务确实只绑定在远端 loopback。
- `GET /mcp` 不是健康检查：MCP 请求是带 JSON-RPC 请求体的 `POST /mcp`；浏览器直接访问 `/mcp` 得到的 4xx 属预期。

## 通用验证

所有客户端连接前先确认协议层可用（正确令牌、已起隧道）：

- 无令牌或错误令牌 `POST /mcp` 返回 401；正确令牌 `initialize` 成功，`tools/list` 返回服务登记表中的工具数量与命名（MySQL 为 14 个）。
- MySQL：`search_objects_b_inspection_platform` 能查元数据；`execute_sql_<id>` 执行 `SELECT 1` 与受限聚合查询，只输出计数/截断结果，不输出业务原文；提交 DDL/DML 应返回只读拒绝（如 `READONLY_VIOLATION`）。
- 客户端验证以其自身工具/会话检查为准，见各客户端文档；未实际调用工具前不要宣称客户端已完成端到端调用。

## 其他 HTTP MCP 客户端

传输类型选 Streamable HTTP，URL 用端点表中本机地址，请求头加 `Authorization: Bearer <token>`；不启用 OAuth。若客户端只能把令牌明文存进配置文件，先评估本机文件权限与同步范围，优先选择支持环境变量或受保护凭据存储的客户端；确认可行后再添加。

## 常见问题

| 现象 | 常见原因与处理 |
| --- | --- |
| 连接被拒绝 / 超时 | 隧道未启动或已退出；先起隧道并用端点表核对端口。系统代理劫持 loopback 时用 `--noproxy '*'`。 |
| 401 | 令牌错误、未注入实际发起连接的进程，或客户端写在配置里的变量名不是约定的 `<SERVICE>_MCP_TOKEN`。 |
| Codex 报环境变量未设置 | Codex 共享 daemon 的进程环境是启动时固化的，只给新终端设变量不够；见 [Codex 接入](access/codex.md)。 |
| 客户端只看到 `magpie` 入口 | Magpie 开启了 MCP router/hub，由它转发 Library 中的服务器；这是 Magpie 的客户端行为，与本仓库 `mcp-hub` 模块不是同一概念，见 [Magpie 接入](access/magpie.md)。 |
| 工具数量与预期不符 | 重新 `tools/list` 核对；MySQL 的 source 数量变化会改变工具数量与后缀，检查 `mysql/config/dbhub.toml` 是否与部署手册一致。 |
