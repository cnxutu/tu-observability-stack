# MCP Hub（本地 AI 只读 MCP 统一部署模块）

本模块是 P0-3 的 MCP 统一部署入口：一个 Compose project（`mcp-hub`）、一份 `compose.yaml`、一个 DBHub 2.2.0 容器 `mysql`（当前开发测试环境 `192.168.1.150:18084` 直连，模板默认 `127.0.0.1:18084`；单 Bearer 令牌），同时承载 150 与 123 两个 MySQL 节点的只读查询。每个节点的每个获批库是一个 DBHub source，source id 以 `_150` / `_123` 结尾，因此共有 14 个 source、28 个工具（`execute_sql_<db>_<node>` / `search_objects_<db>_<node>`）；客户端只需连接一个端点即可查询两个节点，按工具名后缀区分节点。

Redis MCP（`redis-150` / `redis-123`）先用上游现成镜像 `mcp/redis` 的 stdio 传输跑通流程：不是常驻 compose 服务、无宿主机端口与令牌，客户端经 SSH 调用 `/home/data/mcp-hub/redis/redis-mcp.sh <150|123>` 按会话拉起容器（`docker run --rm -i`），连 150 与 123 的 Redis db0。该现成镜像没有工具白名单，会暴露全部工具（含写工具），开发环境接受该边界；只读 16 项白名单的版本仅在未发版的上游 main 分支，未采用。细节见 [部署手册 §6.5](docs/deployment.md#65-redis-stdio-mcp150-与-123)。

命名与访问约定：
- 服务与客户端 MCP 名称：`mysql`（单 DBHub 实例）；端口 `192.168.1.150:18084`（当前环境直连；模板默认 `127.0.0.1:18084`）；客户端令牌变量 `MYSQL_MCP_TOKEN`（服务端 `MYSQL_MCP_AUTH_TOKEN`）。单令牌覆盖两个节点。
- source id / 工具后缀：`<database>_<node>`，如 `b_inspection_platform_150`、`b_detect_123`；同名库在两节点各有一个 source，用后缀区分（`c_iot_150` 与 `c_iot_123`）。
- 环境变量：服务公共项 `MYSQL_MCP_*`；节点专属连接与账号用 `MYSQL_MCP_DB_<NODE>_*`（`MYSQL_MCP_DB_150_*`、`MYSQL_MCP_DB_123_*`），每个节点独立只读账号与口令。
- 配置：单文件 `mcp-hub/mysql/config/dbhub.toml`（逐项注释）。仓库 `mcp-hub/` 保存编排、配置与文档；目标机 `/home/data/mcp-hub/` 只放运行所需文件（`compose.yaml`、`.env` 0600、`.env.example`、`mysql/config/dbhub.toml`），不放 README 或 `docs/`。

## 文档导航

- 部署与维护：[部署手册](docs/deployment.md)。含公共流程、`.env` 与 `compose.yaml` 逐项说明、`dbhub.toml` 字段与两节点库清单、两个节点的只读账号、从旧双服务/单服务形态的迁移、接入新节点与新服务的改动清单、验收与回滚。
- 客户端接入：[接入公共入口](docs/access.md)（令牌、直连端点与备用隧道、工具与节点区分、通用验证）→ [Codex](docs/access/codex.md) / [Magpie](docs/access/magpie.md)。
- SkyWalking 的 Horizon MCP 随观测栈维护，见 [SkyWalking MCP 连接说明](../skywalking/docs/mcp.md)，不并入本模块。

## 服务登记表

| 服务 | 容器 | 宿主机发布 | 目标节点与网络 | 服务端令牌变量（`.env`） | 客户端 MCP 名称 | 工具数 |
| --- | --- | --- | --- | --- | --- | --- |
| `mysql` | `mcp-hub-mysql-1` | `192.168.1.150:18084`（模板默认 `127.0.0.1:18084`） | 150 MySQL（外部网络 `mysql-db` → `inspection-platform-product_star-network`，容器名 `mysql`）；123 MySQL（经该网络出网 NAT 到 `192.168.1.123:3306`，依赖 123 既有 3306 发布） | `MYSQL_MCP_AUTH_TOKEN` | `mysql` | 28（14 库 × `execute_sql`/`search_objects`） |
| `redis-150` | 无常驻容器（stdio，按会话 `docker run`） | 无宿主机端口 | 150 Redis（`inspection-platform-product_star-network` 内解析容器名 `redis`，db0） | 无（stdio 经 SSH） | `redis-150` | 53（上游现成镜像全部工具，含写工具） |
| `redis-123` | 无常驻容器（stdio，按会话 `docker run`） | 无宿主机端口 | 123 Redis（默认 bridge 出网 NAT 到 `192.168.1.123:6379`，容器名 `anti-uav-product-redis-1`，依赖 123 既有 6379 发布，db0） | 无（stdio 经 SSH） | `redis-123` | 53（同镜像） |

节点与库清单：

| 节点 | 业务库（source id 加对应后缀） | source / 工具后缀 | 只读账号与来源 |
| --- | --- | --- | --- |
| 150 | `b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp` | `_150`（如 `execute_sql_c_iot_150`） | `mcp_ro@172.12.5.%`（仅 150 外部网络来源） |
| 123 | `b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp` | `_123`（如 `execute_sql_c_iot_123`） | `mcp_ro@192.168.1.150`（150 出网 NAT 源地址） |

端口分配：`mysql` 使用 18084（18083 已被现有 EMQX 占用）；后续新增服务端口部署时先用 `ss -ltn` 与 `docker ps` 实测未占用，再写入本表。`mysql` 不再占用 18085（旧双服务布局已回收）。

## 文件地图

~~~text
仓库 mcp-hub/（文档与编排源）
├── compose.yaml
├── .env.example
├── README.md
├── mysql/config/dbhub.toml      两节点共 14 个 source（id 后缀 _150 / _123）
├── redis/redis-mcp.sh           Redis MCP（stdio）启动器：按 150/123 拉起上游 mcp/redis 容器（固定 digest）
├── docs/deployment.md
├── docs/access.md
└── docs/access/{codex,magpie}.md

目标机 /home/data/mcp-hub/（只放运行所需文件）
├── compose.yaml                 来自仓库
├── .env.example                 来自仓库，仅作模板
├── .env                         本机配置，0600，不入 Git
├── mysql/config/dbhub.toml      来自仓库
└── redis/
    ├── redis-mcp.sh             来自仓库，755（Linux 换行）
    ├── redis-mcp-150.env        本机生成，0600，仅 150 Redis 连接参数（REDIS_HOST/PORT/DB/PWD）
    └── redis-mcp-123.env        本机生成，0600，仅 123 Redis 连接参数（REDIS_HOST 为 123 LAN IP）
~~~

仓库根 `scripts/mcp-hub.test.mjs` 等根级静态校验不部署到目标机。目标机只同步运行所需文件，`README.md`、`docs/` 等文档只在仓库维护；同名运行文件与仓库保持 SHA256 一致，不覆盖 `.env`。

## 配置、网络与边界

- 一个 DBHub 容器同时持有两个节点的只读连接：150 走 150 MySQL 所在外部 Docker 网络（容器名 `mysql`）；123 经同一网络出网 NAT 到 `192.168.1.123:3306`（NAT 源地址为 `192.168.1.150`）。跨节点访问依赖 123 既有的 3306 发布，本模块不在 123 或 150 新增端口暴露、不改 MySQL 配置或数据；若该暴露被关闭，123 的 source 即不可达。
- 模板默认只发布 `127.0.0.1:18084` loopback（经 SSH 隧道访问）；当前开发测试环境已获准改为 `192.168.1.150:18084` 内网直连，并在 `.env` 设置 `MYSQL_MCP_ALLOWED_HOSTS=192.168.1.150`（容器内映射 `DBHUB_ALLOWED_HOSTS`）允许该 Host。容器内进程监听 `0.0.0.0` 只是为了让 Docker 端口转发，宿主机暴露面由 compose `ports` 限制；改绑内网 IP 属暴露面变更，须同步配置 `MYSQL_MCP_ALLOWED_HOSTS`。
- 只读采用双层防护：服务侧对每个 source 的工具白名单与只读护栏（`execute_sql` 的 `readonly = true`、`max_rows = 500`、`query_timeout = 30`），数据侧为各节点专用只读 MySQL 账号（仅各自获批库 `SELECT, SHOW VIEW`）。不复用 root/管理员/应用账号，`mysql`、`performance_schema`、`sys` 等系统库不作 source。
- 单 Bearer 令牌覆盖全部 14 个 source（都能被同一客户端令牌查询到）：令牌泄露的影响面是两个节点，不再按节点隔离；需要更小授权面时再按批准拆分令牌/服务。令牌与口令不写入仓库、文档、命令历史或会话；共享令牌不是 OAuth、没有按用户审计；只读不等于字段级脱敏，不要把服务指向生产库或不可信网络。
- Redis MCP 用上游现成镜像 `192.168.1.156:54083/mcp/redis@sha256:e886a7e9...` 的 stdio 传输（serverInfo 1.26.0）：无常驻容器、无宿主机端口、无 HTTP 令牌，无工具白名单——暴露全部 53 个工具（含 `set`/`del`/`expire` 等写工具），且复用 Redis 既有业务口令（150/123 都无 aclfile，不能建持久只读账号）。这是开发环境“先跑通流程”的明确边界：透过 MCP 可对 150/123 的 Redis db0 执行写操作；不要把它接到生产或不可信网络，也不要把 `redis-mcp-150.env` / `redis-mcp-123.env` 当只读凭据。`redis-123` 只接 db0（123 的 db1 存 b-detect 键，未接入），依赖 123 既有 6379 发布。
- Redis 容器（`mcp/redis`）以镜像默认 root 运行 `uv run python src/main.py`；连接参数只经 `--env-file` 注入，不出现在 ssh/docker 命令行参数；`redis-mcp-*.env` 权限 0600、不入 Git。

## 新增或下线内容

### 新增一个数据库（同一节点）

1. `mysql/config/dbhub.toml`：为该节点追加 `[[sources]]`（`id = "<db>_<node>"`、`database = "<db>"`、对应 `${MCP_DB_<node>_*}` 插值）与两条 `[[tools]]`（`execute_sql` 只读 `max_rows=500`、`search_objects`，`source` 指向新 id）；保持逐项注释。
2. 该节点 MySQL：经管理员补授只读账号对新库的 `SELECT, SHOW VIEW`（仅该库、不扩全局权限）。
3. 更新 `README.md` 节点库清单、`docs/deployment.md` 对应节点库清单、`docs/access.md` 工具示例与 `scripts/mcp-hub.test.mjs` 的 expected 列表。
4. 150：备份后同步 `mysql/config/dbhub.toml`，`compose config --quiet` 后仅重建 `mysql`（`up -d --no-deps --pull never --wait --wait-timeout 90 mysql`），复验 `tools/list`（工具数随库数增加）与只读边界。

### 新增一个 MySQL 节点（以接入 123 为模板）

1. 确认目标节点 MySQL 可从 150 访问（同一 Docker 主机可加入其外部网络；跨主机需其既有 LAN 暴露可达，并实测 150 出网 NAT 源地址）。
2. 在目标节点建专用只读账号并限制来源为 150 的出网地址（123 为 `'mcp_ro'@'192.168.1.150'`），仅授该节点获批库 `SELECT, SHOW VIEW`；不改其它账号与 MySQL 配置。
3. `.env.example` 与目标机 `.env` 追加 `MYSQL_MCP_DB_<NODE>_HOST/USER/PASSWORD`（口令与其它节点不同）；`compose.yaml` 的 `mysql.environment` 追加映射 `MCP_DB_<NODE>_HOST/USER/PASSWORD: ${MYSQL_MCP_DB_<NODE>_*}`。
4. `mysql/config/dbhub.toml` 追加该节点各库 source（id 后缀 `_<node>`，字段 `${MCP_DB_<node>_*}`）。
5. 更新 `README.md` 登记表/库清单、`docs/deployment.md` 节点清单与账号 SQL/验收、`docs/access.md` 与客户端文档（仍是一个端点 `mysql`，说明新增节点的工具后缀）、`AGENTS.md` 与根 `README.md` 的节点描述、`scripts/mcp-hub.test.mjs`。
6. 150：`compose config --quiet` 后仅重建 `mysql`；按部署手册验收（28+ 工具、新节点 source 查询成功、旧节点仍成功、写入被拒）。
7. 回滚：恢复备份的 compose/TOML/.env 并重建 `mysql`；在目标节点按批准 `DROP USER`；不动其它服务与 MySQL 数据。

### 新增一种中间件服务（redis、mq 等）

按独立服务追加（复用同 service 名规则与独立端口/令牌；如要同中间件多节点也可在同服务内用 `_<node>` 区分 source）。确认镜像版本、只读边界与网络路径后追加 compose 服务、`.env` 变量块、`mcp-hub/<service>/config/`（仅需要配置时）、部署手册专节、接入端点表/客户端文档与测试。实际接入前不预建占位服务或空目录。当前 Redis 采用 stdio 形态（`mcp-hub/redis/redis-mcp.sh` + 0600 env 文件），后续中间件若选 stdio 同样不走 compose；若后续把 Redis 换回 HTTP+白名单版本（上游 main 固定 commit），再按 compose 服务形态改造。

### 下线一个节点或服务

先从接入/部署文档与测试移除对应 source 或服务，再删除 compose 服务/环境映射、`.env` 变量块、TOML 中该节点 source 与配置目录（按需备份）；目标机仅重建/移除受影响容器（不 `down` 整个 hub）；涉及账号的按批准 `DROP USER`；同步 README 登记表。下线节点时若同节点还有其它source 保留，则只删对应 source/账号授权。

## 本地审核

需要 Node.js 22+、Docker Compose v2.20+。静态校验不需要 Docker 引擎，不拉镜像、不启动容器、不连接服务器。

~~~sh
npm ci --ignore-scripts
npm test
git diff --check
~~~
