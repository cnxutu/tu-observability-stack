# MCP Hub 部署与维护手册

本手册用于在开发/测试机首次部署、恢复部署上下文、从旧布局迁移、接入新数据库/节点以及日常更新 `mcp-hub`。先读仓库根 `AGENTS.md` 与模块 [README](../README.md)，再执行本页。

部署位置约定：`/home/data/mcp-hub/`（目标机部署目录，当前为 150）与仓库 `mcp-hub/` 同构。一个 Compose project（`mcp-hub`）、一份 `compose.yaml`、一份 0600 `.env` 管理所有只读 MCP 服务；当前唯一常驻 compose 服务 `mysql` 是一个 DBHub 2.2.0 容器，同时承载 150 与 123 两个 MySQL 节点的只读 source（14 个 source、28 个工具，source id 以 `_150` / `_123` 结尾）。Redis MCP（`redis-150` / `redis-123`）用上游现成镜像 `mcp/redis` 的 stdio 传输，不是常驻服务、无宿主机端口，由客户端经 SSH 调用 `/home/data/mcp-hub/redis/redis-mcp.sh <150|123>` 按会话拉起容器（见 §6.5）。目标机只放运行所需文件，README 与 `docs/` 只在仓库维护、不部署。

本手册按内容分节：第 1–4、7–11 节是 hub 公共内容；第 5 节是 `mysql` 服务与 `dbhub.toml`、第 6 节是两节点 MySQL 只读账号与镜像准备、第 6.5 节是 Redis MCP（stdio）；后续新增数据库、节点或中间件按同样结构追加。

## 1. 输入与前置条件

部署、迁移或接入新库/新节点前确认以下事实，缺项先只读核实而不是假设：

- 目标主机 SSH 可用；当前 hub 部署在 150（`192.168.1.150`），`/home/data/mcp-hub/` 对部署账号可写；本地编辑与静态校验不代表获准部署或变更。
- 目标机 Docker Compose v2.20+，本地静态校验需 Node.js 22+。
- 目标节点 MySQL 事实（当前两个节点）：
  - 150：MySQL 5.7.44、容器 `mysql`、所在 Docker 网络 `inspection-platform-product_star-network`（`172.12.5.0/24`）；只读账号 `mcp_ro@172.12.5.%` 仅获 7 个业务库 `SELECT, SHOW VIEW`。
  - 123：主机 `b-detect-123`（`192.168.1.123`）、MySQL 5.7.44、容器 `mysql`（网络 `star-network`）；既有发布 `0.0.0.0:3306->3306`；150 的 DBHub 容器经 150 外部 Docker 网络出网 NAT 可到 `192.168.1.123:3306`，123 侧观测到的来源为 `192.168.1.150`；只读账号 `mcp_ro@192.168.1.150` 仅获 123 的 7 个业务库 `SELECT, SHOW VIEW`。
  - 以上为开发环境实测事实；迁移环境以只读勘察为准。若 123 的 3306 发布被关闭，123 的 source 将不可达，需另批准替代路径。
- 目标节点 Redis 事实（当前两个节点，2026-12-17 只读勘察）：
  - 150：Redis 7.4.3 standalone，容器 `redis`，网络 `inspection-platform-product_star-network`（与 150 MySQL 同网），已发布 `0.0.0.0:6379`，`conf` 目录为空、无 aclfile；仅 `default` 用户，db0 约 100 keys。口令来自容器环境变量 `REDIS_PASSWORD`。
  - 123：Redis 7.4.3 standalone，容器 `anti-uav-product-redis-1`，网络 `star-network`，已发布 `0.0.0.0:6379`，有 `redis.conf` 但无 aclfile；db0 约 311 keys、db1 约 279 keys（b-detect 键，未接入）。150 容器出网可 TCP 连 `192.168.1.123:6379`。
- 150 宿主机端口：`MYSQL_MCP_PORT` 模板 18084（18083 已被 EMQX 占用）；部署前用 `ss -ltn` 与 `docker ps` 核实未被占用；冲突时改 `.env` 并同步模板、测试与文档，不占用其它服务端口。Redis MCP 为 stdio，不占宿主机端口。
- Redis 现成镜像：`192.168.1.156:54083/mcp/redis@sha256:e886a7e9990a084a20d46adcea8e7c89d539271f1b453ffabdce4c3f96f27fa0`（内网镜像站已有；运行 `uv run python src/main.py`，serverInfo Redis MCP Server 1.26.0，暴露 53 个工具含写工具，无 HTTP/白名单）。
- 镜像：固定 tag 已缓存/可拉取（DBHub 2.2.0，镜像 ID `sha256:49c1af2b...`），拉取或导入见 6.4，不使用 `latest`。
- 现有部署形态：决定走首次部署、迁移（旧双服务 `mysql-150`/`mysql-123` 或更早的单服务 `mysql` → 当前单容器双节点布局）、接入新库/节点还是日常更新。
- 操作授权：新建/修改 MySQL 只读账号、停止或重建容器属于 Planned Runtime Change，需任务阶段明确批准；本手册不自动授权。

## 2. 部署目录与文件对照

~~~text
仓库 mcp-hub/（文档与编排源）          目标机 /home/data/mcp-hub/（只放运行所需文件）
├── compose.yaml                      compose.yaml                统一编排：单服务 mysql（双节点 source）
├── .env.example                      .env.example                模板（不覆盖 .env）
├── mysql/config/dbhub.toml           mysql/config/dbhub.toml     14 个 source（_150/_123）与只读工具
├── redis/redis-mcp.sh                redis/redis-mcp.sh          Redis MCP（stdio）启动器，755
├── README.md                         —— 不同步
├── docs/deployment.md                —— 不同步
├── docs/access.md                    —— 不同步
└── docs/access/{codex,magpie}.md     —— 不同步
                                      .env                        本机配置，0600，不入 Git
                                      redis/redis-mcp-150.env     本机生成，0600，150 Redis 连接参数
                                      redis/redis-mcp-123.env     本机生成，0600，123 Redis 连接参数
~~~

- 只同步运行所需文件到目标机：`compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`、`redis/redis-mcp.sh`；不覆盖既有 `.env`，不部署仓库 `redis/` 之外的构建文件（仓库 `redis/` 仅 `redis-mcp.sh` 一个可执行文件；`redis-mcp-*.env` 在目标机生成、不入 Git）。
- 文档（`README.md`、`docs/**`）只在仓库维护，不部署到目标机；目标机不放 README、README.local.md 或 docs/。仓库根 `scripts/`、`docs/verification.md` 同样不部署。
- 更新、迁移或接入新库/节点前先备份目标机的 `compose.yaml`、`mysql/config/dbhub.toml` 与 `.env`。

## 3. `.env` 逐项说明

模板：[../.env.example](../.env.example)。复制为 `/home/data/mcp-hub/.env` 后设 `0600`；随机凭据在目标机生成或在迁移时保留，不打印到屏幕、日志或会话。每个变量在模板中都有对应注释，修改模板时保持注释与变量一一对应。

| 变量 | 必填 | 模板默认 | 作用 | 改动影响/备注 |
| --- | --- | --- | --- | --- |
| `COMPOSE_PROJECT_NAME` | 是 | `mcp-hub` | Compose project 名；容器名为 `mcp-hub-mysql-1` | 改变会让旧容器成为孤儿 |
| `MYSQL_MCP_IMAGE` | 是 | `bytebase/dbhub:2.2.0` | DBHub 镜像（固定 tag，不用 `latest`） | 换值后仅重建 `mysql` |
| `MYSQL_MCP_MEMORY_LIMIT` | 否 | `256m` | `mysql` 容器内存上限（空载约 65 MiB） | 变化后重建 `mysql` |
| `MYSQL_MCP_BIND_IP` | 否 | `127.0.0.1` | 宿主机发布地址（模板默认仅 loopback，经 SSH 隧道；当前开发测试环境为 `192.168.1.150` 直连） | 改内网 IP 属暴露面变更，须另批并同步设置 `MYSQL_MCP_ALLOWED_HOSTS` |
| `MYSQL_MCP_ALLOWED_HOSTS` | 否 | 空 | 内网直连时允许的 Host 主机名/IP（容器内映射 `DBHUB_ALLOWED_HOSTS`，不写端口、不要用 `*`）；当前环境为 `192.168.1.150` | 留空仅允许 loopback；改绑时必须与 `MYSQL_MCP_BIND_IP` 同步并重建 `mysql` |
| `MYSQL_MCP_PORT` | 否 | `18084` | 宿主机发布端口（映射容器 8080） | 部署前核实未占用；改动同步测试、端点表与客户端 |
| `MYSQL_MCP_AUTH_TOKEN` | 是 | 空（必填） | 服务 HTTP Bearer 令牌（容器内映射为 `DBHUB_AUTH_TOKEN`，单令牌覆盖 14 个 source）；支持逗号分隔多值轮换 | 客户端环境变量名 `MYSQL_MCP_TOKEN`；改动后重建 `mysql` |
| `MYSQL_MCP_DB_NETWORK` | 是 | 150 的 MySQL 网络示例 | 150 外部 Docker 网络（须已存在，本模块不创建）；同时提供出网 NAT 访问 123 | 改变后重建 `mysql`；150 账号来源网段与 123 观测到的 NAT 源地址都随之核对 |
| `MYSQL_MCP_DB_150_HOST` | 是 | `mysql` | 150 MySQL 容器名（同一外部网络内可解析） | 换环境时同步 dbhub.toml 与授权 |
| `MYSQL_MCP_DB_150_USER` | 是 | `mcp_ro` | 150 专用只读账号 | 不复用 root/应用账号 |
| `MYSQL_MCP_DB_150_PASSWORD` | 是 | 空（必填） | 150 只读账号口令 | 轮换时同步 MySQL 账号与 `.env` 后重建 `mysql`；与 123 口令不同 |
| `MYSQL_MCP_DB_123_HOST` | 是 | `192.168.1.123` | 123 MySQL 的 LAN IP（跨 Docker 主机，不能写容器名 `mysql`） | IP 变化时同步更新；依赖 123 既有 3306 发布 |
| `MYSQL_MCP_DB_123_USER` | 是 | `mcp_ro` | 123 专用只读账号（仅来源 192.168.1.150） | 不复用 150 账号或 123 管理员账号 |
| `MYSQL_MCP_DB_123_PASSWORD` | 是 | 空（必填） | 123 只读账号口令 | 与 150 口令不同；轮换时同步 123 MySQL 账号与 `.env` 后重建 `mysql` |

## 4. `compose.yaml` 逐项说明

文件：[../compose.yaml](../compose.yaml)。每个字段的作用与改动注意事项已写在文件注释内；下表用于维护时集中查对。

| 项 | 当前值/来源 | 作用与为什么 | 修改时注意 |
| --- | --- | --- | --- |
| `name` | `${COMPOSE_PROJECT_NAME:-mcp-hub}` | 固定 project 名，容器名派生为 `mcp-hub-<service>-1` | 所有 MCP 服务同属一个 project |
| `x-logging` | json-file，`max-size: 20m`、`max-file: 3` | 共用日志轮转，防日志占满磁盘 | 各服务 `logging: *logging` |
| `services.mysql.image` | `${MYSQL_MCP_IMAGE:?}` | 固定 DBHub 镜像；`:?` 缺变量时渲染失败 | 不用 `latest`；升级核对上游后只重建 `mysql` |
| `services.mysql.init/restart` | `true` / `unless-stopped` | 初始化进程处理信号；异常退出或宿主重启后拉起，人工 stop 不自动恢复 | 保持与仓库其它服务一致 |
| `services.mysql.mem_limit/cpus` | `${MYSQL_MCP_MEMORY_LIMIT:-256m}` / `0.5` | 资源上限，避免异常膨胀影响宿主 | 调整后同步 `.env` 并仅重建 `mysql` |
| `services.mysql.environment.TRANSPORT/PORT/DBHUB_HOST/TZ` | `http` / `8080` / `0.0.0.0` / `Asia/Shanghai` | Streamable HTTP；容器内监听 0.0.0.0 仅为 Docker 端口转发可达；时区配合 TOML `+08:00` | 宿主机暴露由 `ports` 控制；改端口同步 healthcheck URL |
| `services.mysql.environment.DBHUB_AUTH_TOKEN` | `${MYSQL_MCP_AUTH_TOKEN:?}` | HTTP Bearer 令牌，`/healthz` 免鉴权，其余 `POST /mcp` 需该令牌 | 单令牌覆盖全部 source；轮换后重建 `mysql` |
| `services.mysql.environment.DBHUB_ALLOWED_HOSTS` | `${MYSQL_MCP_ALLOWED_HOSTS:-}` | Host/Origin 校验（DNS rebinding 保护）；内网直连时允许绑定 IP | 留空仅允许 loopback；当前环境用 `192.168.1.150`；不要用 `*` |
| `services.mysql.environment.MCP_DB_150_*` | `MCP_DB_150_HOST/USER/PASSWORD: ${MYSQL_MCP_DB_150_*:?}` | 供 dbhub.toml 中 `${MCP_DB_150_*}` 插值（150 的 7 个 source） | 容器内变量名与 TOML 引用固定；口令只经 env 注入 |
| `services.mysql.environment.MCP_DB_123_*` | `MCP_DB_123_HOST/USER/PASSWORD: ${MYSQL_MCP_DB_123_*:?}` | 供 dbhub.toml 中 `${MCP_DB_123_*}` 插值（123 的 7 个 source） | 123 HOST 必须是 LAN IP，不能写容器名 `mysql` |
| `services.mysql.command` | `['--config', '/app/dbhub.toml']` | 只加载挂载的合并 TOML，`--config` 不与 `--dsn` 同用 | 保持显式加载 |
| `services.mysql.ports` | `${MYSQL_MCP_BIND_IP:-127.0.0.1}:${MYSQL_MCP_PORT:-18084}:8080` | 模板默认发布 loopback 18084 到容器 8080；当前环境发布 `192.168.1.150:18084` 直连 | 旧 18085 不再使用；改绑内网 IP 需另批并配置 `MYSQL_MCP_ALLOWED_HOSTS` |
| `services.mysql.volumes` | `./mysql/config/dbhub.toml` → `/app/dbhub.toml` 只读，`create_host_path:false` | 只读挂载合并配置，路径错误不自动建空目录 | 不按节点拆分文件或目录 |
| `services.mysql.networks` | `[mysql-db]` | 接入 150 的 MySQL 外部网络（解析容器名 `mysql`），并借其出网 NAT 访问 123 LAN IP | 不要额外加入业务默认网络；跨节点依赖 123 既有 3306 暴露 |
| `services.mysql.healthcheck` | 容器内 Node `fetch` `/healthz`，15s 间隔、5s 超时、10 次重试、15s 启动宽限 | 200 判定健康；用镜像自带 Node；source 为 `lazy`，数据库不可达时容器可能仍 healthy | 验收必须对两节点 source 实际 `execute_sql` 查询，不能只看 healthy |
| `networks.mysql-db` | `external: true`，`name: ${MYSQL_MCP_DB_NETWORK:?}` | 引用 150 已存在的外部网络，本模块不创建/修改 | 网络不存在会启动失败 |
| 后续 redis/mq 等服务 | — | 在 `services` 下追加独立服务并逐项注释 | 新服务独立端口/令牌/配置目录；确认网络与只读边界后追加 |

## 5. `mysql` 服务与 `mysql/config/dbhub.toml`

### 5.1 `mysql/config/dbhub.toml` 逐项说明

文件：[../mysql/config/dbhub.toml](../mysql/config/dbhub.toml)。单文件包含 14 个 source（150 的 7 个、123 的 7 个）；口令与连接目标不写入本文件，全部经容器环境变量插值。150 与 123 各首个 source 在文件内有逐行注释。

| 项 | 值/来源 | 作用与为什么 | 修改时注意 |
| --- | --- | --- | --- |
| `[[sources]].id` | `<db>_150` 或 `<db>_123` | source 唯一标识，进入工具名后缀与日志；同名库靠节点后缀区分 | 改 id 会改变客户端工具名；字母/数字/下划线 |
| `description` | 固定文本（含 `on node 150/123`） | 给模型看的数据源说明，注明节点与只读 | 不放凭据；新增 source 沿用该格式 |
| `type` | `mysql` | 数据库驱动类型 | 当前场景不使用其它类型 |
| `host` | `${MCP_DB_150_HOST}` 或 `${MCP_DB_123_HOST}` | 150 取容器名 `mysql`；123 取 `.env` 的 LAN IP `192.168.1.123` | 与 `.env` 对应 `MYSQL_MCP_DB_<NODE>_HOST` 一致 |
| `port` | `3306` | 两节点 MySQL 端口；123 依赖既有 `0.0.0.0:3306` 发布 | 目标端口变化需同步确认可暴露策略 |
| `database` | 原库名（如 `c_iot`） | 目标库名；同节点 source id 由库名加后缀构成 | 与 `id` 的库名部分一致，便于对照 |
| `user` / `password` | `${MCP_DB_150_USER}` / `${MCP_DB_150_PASSWORD}`；123 同理 | 各节点只读账号凭据（容器 env 插值） | 禁止明文；两节点账号口令分离 |
| `connection_timeout` | `10` | 建连超时秒数；跨主机 123 可按实测调整 | 不要求启动时连接（lazy） |
| `query_timeout` | `30` | 单条查询最长执行秒数（MySQL 5.7 经 `max_execution_time` 生效） | 与客户端 `tool_timeout_sec` 协调 |
| `pool_max_connections` | `3` | 每 source 连接池上限 | 14 个 source 共用小池，防止占满 MySQL 连接数 |
| `lazy` | `true` | 惰性建连，首次调用该 source 工具时才连接 | 启动不依赖每库在线 |
| `timezone` | `"+08:00"` | DATETIME 解释时区 | 与容器 `TZ=Asia/Shanghai` 一致，按样本核对 |
| `[[tools]].name` | `execute_sql` / `search_objects` | 工具白名单；某 source 出现任意 `[[tools]]` 后只暴露列出的工具，因此二者必须成对列出 | 新增/删除工具同步验收断言 |
| `[[tools]].source` | 对应 source id（带节点后缀） | 工具所属 source | 必须与对应 source id 一致 |
| `[[tools]].readonly` | `true` | DBHub 事务级只读护栏（非权限边界，兜底靠只读账号） | 不关闭 |
| `[[tools]].max_rows` | `500` | 单次结果截断上限（超出标记 `truncated`） | 调整后按大结果构造查询复验 |

### 5.2 source 与工具清单

两个及以上 source 时，DBHub 给工具名追加 `_<source_id>` 后缀。当前 14 个 source → 28 个工具：

| 节点 | 库 → source id（工具 `execute_sql_<id>` / `search_objects_<id>`） |
| --- | --- |
| 150 | `b_algorithm_gateway`→`b_algorithm_gateway_150`、`b_inspection_platform`→`b_inspection_platform_150`、`c_iot`→`c_iot_150`、`c_system`→`c_system_150`、`c_tag`→`c_tag_150`、`nacos`→`nacos_150`、`wvp`→`wvp_150` |
| 123 | `b_detect`→`b_detect_123`、`c_iot`→`c_iot_123`、`c_system`→`c_system_123`、`c_tag`→`c_tag_123`、`f_uav_data_dispatch`→`f_uav_data_dispatch_123`、`nacos`→`nacos_123`、`wvp`→`wvp_123` |

同名库（`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp`）在两个节点各有一个 source，分别暴露为 `_150` 与 `_123` 工具；`mysql`、`performance_schema`、`sys` 等系统库不作 source。保留 `#` 注释，不要批量重排或抽公共片段破坏 TOML 结构；DBHub 支持热重载，但增删 source/tools 结构后按本手册仅重建 `mysql` 并复验 `tools/list`。

## 6. 只读 MySQL 账号（两个节点，唯一数据库变更）

两个节点各用独立专用只读账号，只授各自获批库的 `SELECT, SHOW VIEW`，来源限制为实际访问来源，不复用 root/管理员/应用账号。

- 150：`mcp_ro@172.12.5.%`（MySQL 5.7.44，7 库，已存在；迁移不改账号、授权、口令或数据）。
- 123：`mcp_ro@192.168.1.150`（MySQL 5.7.44，7 库；150 的 DBHub 容器出网经 NAT 后源地址为 `192.168.1.150`）。

首次部署或接入新节点时的 SQL 形状（口令占位，实际值从 `.env` 对应 `MYSQL_MCP_DB_<NODE>_PASSWORD` 读取且不输出）：

~~~sql
-- 在 150 的 MySQL 管理员会话执行
CREATE USER 'mcp_ro'@'172.12.5.%' IDENTIFIED BY '<from MYSQL_MCP_DB_150_PASSWORD>';
GRANT SELECT, SHOW VIEW ON `b_algorithm_gateway`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `b_inspection_platform`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_iot`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_system`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_tag`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `nacos`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `wvp`.* TO 'mcp_ro'@'172.12.5.%';
-- 回滚：DROP USER 'mcp_ro'@'172.12.5.%';

-- 在 123 的 MySQL 管理员会话执行
CREATE USER 'mcp_ro'@'192.168.1.150' IDENTIFIED BY '<from MYSQL_MCP_DB_123_PASSWORD>';
GRANT SELECT, SHOW VIEW ON `b_detect`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `c_iot`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `c_system`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `c_tag`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `f_uav_data_dispatch`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `nacos`.* TO 'mcp_ro'@'192.168.1.150';
GRANT SELECT, SHOW VIEW ON `wvp`.* TO 'mcp_ro'@'192.168.1.150';
-- 回滚：DROP USER 'mcp_ro'@'192.168.1.150';
~~~

- 执行时经对应节点 MySQL 容器内管理员环境变量认证（如 `docker exec -i mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot'`），SQL 从标准输入传入；口令不打印、不写命令行参数或文档。
- 核对 `SHOW GRANTS`：仅 7 库 `SELECT, SHOW VIEW` 与默认 `USAGE`，无全局权限、`FILE`、`PROCESS`、`SUPER`。
- 123 账号来源只允许 `192.168.1.150`（不要放宽为 `%`）；若 150 的 LAN IP/出网 NAT 源或网络模式变化导致 `Access denied for user 'mcp_ro'@'...'`，先核实新源地址再经批准调整来源。
- 不改 123 现有账号（root/admin）、不改任一 MySQL 的配置/数据/端口/网络、不重启 MySQL；123 既有 `character-set.cnf`/`observability.cnf` world-writable 告警与 3306 对外暴露属既有状态，本手册不处理。

### 6.4 镜像准备

先用固定 tag 显式拉取，再以 `--pull never` 启动，避免运行中静默更新：

~~~bash
docker pull bytebase/dbhub:2.2.0
docker image inspect bytebase/dbhub:2.2.0 --format '{{.Id}} {{.Os}}/{{.Architecture}} {{json .RepoDigests}}'
~~~

核对平台 `linux/amd64` 或 `linux/arm64` 与 image ID/RepoDigest；升级前核对上游只读实现与配置字段，不用 `latest`。目标机直拉失败或网络受限时按 [SkyWalking 离线镜像传输说明](../../skywalking/docs/image-transfer.md) 的 `docker save/load` + sha256 校验处理（开发机 150 的 DBHub 2.2.0 即经离线导入，image ID `sha256:49c1af2b...`、`linux/amd64`，离线导入后 `RepoDigests` 为空属正常）。

## 6.5 Redis stdio MCP（150 与 123）

### 6.5.1 形态与边界

- 采用上游现成镜像 `192.168.1.156:54083/mcp/redis@sha256:e886a7e9990a084a20d46adcea8e7c89d539271f1b453ffabdce4c3f96f27fa0`（内网镜像站已有；上游 Docker Hub `mcp/redis:latest` 同一镜像，按 digest 固定）的 **stdio** 传输（镜像默认 `uv run python src/main.py`）。不是常驻 compose 服务，不占宿主机端口、无 HTTP 令牌。
- 客户端经 SSH 调用 `/home/data/mcp-hub/redis/redis-mcp.sh <150|123>` 按会话拉起容器（`docker run --rm -i`），通过标准输入输出收发 MCP JSON-RPC；连接参数由 0600 的 `redis/redis-mcp-150.env` / `redis-mcp-123.env` 经 `--env-file` 注入（变量名 `REDIS_HOST/REDIS_PORT/REDIS_DB/REDIS_PWD`），不出现在命令行参数。
- 为什么现在用 stdio：README 里的 Streamable HTTP / Bearer 令牌 / `MCP_REDIS_ALLOWED_TOOLS` 只在未发版的上游 main 分支；PyPI 0.5.1 与现成镜像只支持 stdio 且没有工具白名单，会暴露全部工具（实测 53 个，含 `get/hget/...` 与 `set/del/expire/rename` 等写工具），复用 Redis 既有业务口令（两节点都无 aclfile，不能建持久只读账号）。**这是开发环境先跑通流程的边界：不提供只读保证，可经 MCP 写 150/123 Redis db0**；不要指向生产或不可信网络。后续要只读可改上游 main 固定 commit 自建镜像换取 HTTP+令牌+16 项只读白名单（属另一轮变更）。
- 节点连接：`150` 用 `--network inspection-platform-product_star-network` 解析容器名 `redis`；`123` 用 docker 默认 bridge 出网 NAT 到 `192.168.1.123:6379`（依赖 123 既有 6379 发布，123 侧容器名 `anti-uav-product-redis-1`）。`redis-123` 只接 db0，123 的 db1（b-detect 键）未接入。

### 6.5.2 目标机构建/部署（无需构建镜像）

1. 拉取并固定镜像（内网镜像站；Docker Hub 直拉很慢或不稳，不用等待）：
   `docker pull 192.168.1.156:54083/mcp/redis:latest`，再以 `docker image inspect 192.168.1.156:54083/mcp/redis:latest --format '{{json .RepoDigests}}'` 确认 digest 与脚本一致（当前 `sha256:e886a7e9...f27fa0`）。digest 变化则先审后改脚本。
2. 同步仓库 `mcp-hub/redis/redis-mcp.sh` 到 `/home/data/mcp-hub/redis/redis-mcp.sh`（755，LF 换行）。
3. 生成两个连接 env 文件（0600，不入 Git，不打印值）：
   - `redis/redis-mcp-150.env`：`REDIS_HOST=redis`、`REDIS_PORT=6379`、`REDIS_DB=0`、`REDIS_PWD=<150 容器 redis 的 REDIS_PASSWORD>`；
   - `redis/redis-mcp-123.env`：`REDIS_HOST=192.168.1.123`、`REDIS_PORT=6379`、`REDIS_DB=0`、`REDIS_PWD=<123 容器 anti-uav-product-redis-1 的 REDIS_PASSWORD>`；
   口令从对应容器环境变量读取（`docker inspect <容器> --format '{{range .Config.Env}}{{println .}}{{end}}'` 过滤 `REDIS_PASSWORD=`），不输出到会话或日志。
4. 冒烟（在 150 或经 SSH）：`ssh -T <150 别名> /home/data/mcp-hub/redis/redis-mcp.sh 150`，发送 `initialize`、`tools/list`、`tools/call dbsize` 应返回成功（实测 `tools/list` 53 个工具、`dbsize` 返回 150 的 db0 键数）；`123` 同理返回 123 db0 键数。

### 6.5.3 验收与回滚（Redis stdio）

- 脚本可执行、文件 755；两个 env 文件 0600 且只含 4 个连接键；`compose.yaml` 仍只有 `mysql` 一个服务，无新增宿主机监听、无常驻新容器；其余容器 ID/StartedAt 不变。
- 经 SSH stdio 实跑：`initialize` 返回 `Redis MCP Server`，`tools/list` 53 个工具，`tools/call dbsize` 分别命中 150 与 123 的 db0；不修改 Redis 配置/数据。
- 回滚：删除 `/home/data/mcp-hub/redis/`（脚本与两个 env 文件），撤销文档/测试改动即可；不影响 `mysql` 容器与 `mcp-hub` compose；镜像可保留或 `docker rmi`（待确认）。

## 7. 启动、迁移与执行记录

### 7.1 当前迁移：双服务（mysql-150 + mysql-123）→ 单 `mysql` 服务承载双节点（2026-12-17 执行）

适用前提：目标机当前为双服务布局（Compose 服务 `mysql-150`、`mysql-123`；容器 `mcp-hub-mysql-150-1`、`mcp-hub-mysql-123-1`；配置目录 `mysql-150/config/`、`mysql-123/config/`；`.env` 中 `MYSQL_150_MCP_*`、`MYSQL_123_MCP_*`；端口 18084、18085）。迁移后为单服务 `mysql`、单端口 18084、单令牌，两节点作为同一 DBHub 的 14 个 source（`_150`/`_123` 后缀）。不新建/修改任何 MySQL 账号（沿用 150 与 123 已有 `mcp_ro` 只读账号及口令），不改 MySQL 数据。

1. 备份与记录基线：备份目标机 `/home/data/mcp-hub/` 的 `compose.yaml`、`.env.example`、`mysql-150/`、`mysql-123/` 与 `.env` 到部署目录之外的备份位置（目录 0700、`.env` 0600）；记录全容器 ID/StartedAt/image 基线。
2. 150 转换 `.env`（0600，不打印值），旧双服务变量映射：
   - `MYSQL_150_MCP_IMAGE`→`MYSQL_MCP_IMAGE`、`MYSQL_150_MCP_MEMORY_LIMIT`→`MYSQL_MCP_MEMORY_LIMIT`、`MYSQL_150_MCP_BIND_IP`→`MYSQL_MCP_BIND_IP`、`MYSQL_150_MCP_PORT`→`MYSQL_MCP_PORT`、`MYSQL_150_MCP_DB_NETWORK`→`MYSQL_MCP_DB_NETWORK`、`MYSQL_150_MCP_AUTH_TOKEN`→`MYSQL_MCP_AUTH_TOKEN`（令牌沿用原值）、`MYSQL_150_MCP_DB_HOST/USER/PASSWORD`→`MYSQL_MCP_DB_150_HOST/USER/PASSWORD`
   - `MYSQL_123_MCP_DB_HOST/USER/PASSWORD`→`MYSQL_MCP_DB_123_HOST/USER/PASSWORD`
   - 移除不再使用的 `MYSQL_123_MCP_IMAGE/MEMORY_LIMIT/BIND_IP/PORT/AUTH_TOKEN`（单服务只保留一个镜像/端口/令牌；123 令牌不再使用）
   - `COMPOSE_PROJECT_NAME=mcp-hub` 不变
3. 同步运行文件到 `/home/data/mcp-hub/`：`compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`（14 source 合并配置）；移除旧 `mysql-150/`、`mysql-123/` 目录；不部署 README 与 `docs/`。
4. 停止并移除旧容器 `mcp-hub-mysql-150-1` 与 `mcp-hub-mysql-123-1`；确认 18084 空闲（18085 不再使用；可移除不再被使用的 `mcp-hub_default` 网络），执行：

~~~bash
cd /home/data/mcp-hub
docker compose --env-file .env -f compose.yaml config --quiet
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql
docker compose --env-file .env -f compose.yaml ps mysql
~~~

5. 按第 9 节验收并对比基线：只允许新增 `mcp-hub-mysql-1`、旧 mcp-hub 容器消失；其它容器（含 150/123 MySQL）ID/StartedAt 未变；把脱敏结果追加到 `docs/verification.md`。
6. 迁移回滚：停删新 `mcp-hub-mysql-1`，恢复备份的 `compose.yaml`、`mysql-150/`、`mysql-123/`、旧 `.env` 到 `/home/data/mcp-hub/`，用旧文件执行 `docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql-150 mysql-123`；保留新文件现场待排查，不自动删除任何 MySQL 数据或账号。

### 7.2 首次部署（全新环境参考）

1. 准备 `/home/data/mcp-hub/`，只同步运行文件（见第 2 节）。2. 复制 `.env.example` 为 `.env` 并设 0600，按第 3 节填值（随机凭据在目标机生成，不打印；两节点口令各自独立）。3. 按第 6 节在 150 与 123 分别建只读账号（如不存在）。4. 按 6.4 准备镜像。5. `config --quiet` 后 `up -d --no-deps --pull never --wait --wait-timeout 90 mysql`，按第 9 节验收。

### 7.3 后续新增数据库、节点或中间件时的改动清单

- 新增数据库（同一节点）：`mysql/config/dbhub.toml` 加 `<db>_<node>` source 与两条只读 tools；目标 MySQL 补授该库 `SELECT, SHOW VIEW`；更新 README/部署手册库清单、`docs/access.md` 工具示例、`scripts/mcp-hub.test.mjs` 的 expected 列表；150 `compose config --quiet` 后仅重建 `mysql` 并复验 `tools/list` 与只读边界。
- 新增 MySQL 节点：在目标节点建只读账号并限制来源为 150 出网地址（只授获批库 `SELECT, SHOW VIEW`，不改其它账号/配置）；`.env.example`/`.env` 加 `MYSQL_MCP_DB_<NODE>_HOST/USER/PASSWORD`；`compose.yaml` 的 `mysql.environment` 加 `MCP_DB_<NODE>_*` 映射；`mysql/config/dbhub.toml` 加该节点各库 source（id 后缀 `_<node>`）；更新 README 登记表/库清单、部署手册（节点清单、账号 SQL、验收）、接入文档与客户端文档、`AGENTS.md`/根 `README.md` 节点描述、测试断言；150 仅重建 `mysql`；仍为单端点 `mysql`、单令牌，新节点通过工具名 `_<node>` 后缀区分。回滚恢复备份并重建 `mysql`，按批准 `DROP USER`。
- 新增中间件服务（redis/mq）：按独立服务追加 `compose` service、`.env` 前缀变量、按需配置目录、部署手册专节、接入端点表/客户端文档与测试；不预建占位服务或空目录。
- 上线/下线任一 source 后：同步 README 登记表、部署手册清单、`docs/access.md` 工具说明与测试；在 150 只重建 `mysql`，不 `down` 整个 hub。

### 7.4 日常更新

改本地仓库 → 静态校验 → 备份目标机对应文件与 `.env` → 同步运行文件 → `docker compose --env-file .env -f compose.yaml config --quiet` → 仅重建 `mysql`（`up -d --no-deps --pull never --wait --wait-timeout 90 mysql`）。`.env` 与 compose 环境变化需重建容器，TOML 热重载但结构调整后也应重建并复验 `tools/list`。不同步仓库根 `scripts/`、`docs/verification.md`；目标机不部署 README、`docs/`。

### 7.5 内网直连变更（当前开发测试环境）

模板默认 loopback + SSH 隧道；当前开发测试环境经授权改为内网直连，改动只涉及 `.env` 与 `compose.yaml` 的 Host 允许项：

1. 备份 `/home/data/mcp-hub/compose.yaml` 与 `.env`（0600）。
2. `.env` 设置 `MYSQL_MCP_BIND_IP=192.168.1.150`、`MYSQL_MCP_ALLOWED_HOSTS=192.168.1.150`（容器内映射 `DBHUB_ALLOWED_HOSTS`；只写主机名/IP，不写端口，不用 `*`）。
3. 同步包含 `DBHUB_ALLOWED_HOSTS` 的 `compose.yaml`，执行 `docker compose --env-file .env -f compose.yaml config --quiet` 后仅重建 `mysql`（`up -d --no-deps --pull never --wait --wait-timeout 90 mysql`）。
4. 验收：150 监听 `192.168.1.150:18084`；本机 `curl.exe --noproxy '*' http://192.168.1.150:18084/healthz` 返回 200；匿名直连 `POST /mcp` 返回 401（不是 403 Host 拒绝）；带正确令牌 `initialize` / `tools/list` 返回 28 个工具。
5. 回滚：恢复备份的 `compose.yaml` 与 `.env`（`MYSQL_MCP_BIND_IP=127.0.0.1`、清空 `MYSQL_MCP_ALLOWED_HOSTS`），仅重建 `mysql`；客户端 URL 改回 loopback 并恢复 SSH 隧道。

## 8. 定向运维命令

~~~bash
cd /home/data/mcp-hub
# 只校验配置，不启动容器
docker compose --env-file .env -f compose.yaml config --quiet
# 只启动/重建 mysql 服务（不做整个 hub 的 down）
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql
# 查看状态与最近日志（避免输出过多）
docker compose --env-file .env -f compose.yaml ps mysql
docker compose --env-file .env -f compose.yaml logs --tail 100 mysql
# 只重启/停止 mysql 服务
docker compose --env-file .env -f compose.yaml restart mysql
docker compose --env-file .env -f compose.yaml stop mysql
~~~

`docker compose --env-file .env -f compose.yaml down` 会停整个 `mcp-hub` project；日常维护不要使用它。操作前记录其它容器 ID/StartedAt/image 基线，操作后对比只允许目标服务变化；不重启 MySQL、不改业务 Compose、不动其它容器。

## 9. 验收清单

| 项目 | 必填结果与边界 |
| --- | --- |
| 静态/一致性 | `npm test` 通过；目标机与本地 `compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`、`redis/redis-mcp.sh` SHA256 一致，且目标机无 README 或 `docs/` 文档文件；`.env` 权限 0600 且全部变量非空；`redis/redis-mcp-*.env` 权限 0600、各仅 4 个键 |
| 镜像/运行 | 仅 `mcp-hub-mysql-1` running/healthy、重启次数 0；镜像 ID/平台与预期一致；Redis stdio 无常驻容器、无新增宿主机端口 |
| 端口/网络 | 当前环境宿主机发布 `192.168.1.150:18084->8080`（模板默认 `127.0.0.1:18084->8080`）；`mysql` 只接 `mysql-db`；旧 `mcp-hub-mysql-150-1`/`mcp-hub-mysql-123-1` 与 18085 不存在 |
| 隔离/基线 | 150 MySQL、123 MySQL、150/123 Redis、业务与观测容器 ID/StartedAt 未变；目标 MySQL/Redis 端口/配置/数据未变；只读账号授权与预期一致 |
| 鉴权 | `mysql` 的 `/healthz` 无令牌 200；匿名/错误令牌 `POST /mcp` 为 401；正确令牌 `initialize`、`tools/list` 成功并返回 28 个工具；Redis stdio 经 SSH 拉起后 `initialize`/`tools/list` 成功（53 个工具） |
| 工具与节点区分 | mysql 工具 id 覆盖两节点各 7 库：`_150`（`b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp`）与 `_123`（`b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp`）；每个 id 均有 `execute_sql_` 与 `search_objects_`；redis-150 与 redis-123 的 `dbsize` 分别返回 150/123 的 db0 键数 |
| 只读边界（逐节点） | mysql：`SHOW GRANTS` 各自仅 7 库 `SELECT, SHOW VIEW`；`execute_sql_b_inspection_platform_150` 与 `execute_sql_b_detect_123` 执行 `SELECT 1` 成功；两边提交写/DDL 均被拒绝（`READONLY_VIOLATION`）；`max_rows`、`query_timeout`、时区按样本验证。redis：现成镜像无白名单，写工具可用（开发环境接受，文档写明） |
| 本机接入 | 当前环境直连 `http://192.168.1.150:18084/healthz` 与 `POST /mcp` 做 HTTP smoke（见 [接入公共入口](access.md)）；默认 loopback 部署经 SSH 隧道转发 18084 |
| 结论 | 逐项标注 passed / failed / not executed，未决项与最小下一步单列 |

## 10. 常见故障

| 现象 | 原因与处理 |
| --- | --- |
| `config` 报某变量必填缺失 | `.env` 缺少 `MYSQL_MCP_*` / `MYSQL_MCP_DB_<NODE>_*` 变量或拼写错；名称必须与第 3 节一致，`:?` 会拒绝空值。 |
| 启动报 18084 已被占用 | 端口被占；迁移时常见原因是旧 `mcp-hub-mysql-150-1` 未移除。核实 `docker ps` 与 `ss -ltn` 后移除旧容器，不要停其它服务。 |
| 启动失败、网络不存在 | `MYSQL_MCP_DB_NETWORK` 对应外部网络不存在或名字拼错；本模块不创建网络。 |
| 容器 healthy 但某个节点查询失败 | `lazy = true` 时健康只看 `/healthz`，数据库错误在工具调用时暴露：检查该 source 的 host/账号/网络（150 看容器名 `mysql` 与外部网络；123 看 150→`192.168.1.123:3306` 可达、123 的 3306 发布是否仍在、`MYSQL_MCP_DB_123_HOST` 是否为 LAN IP）。 |
| 123 报 `Access denied for user 'mcp_ro'@'...'` | 150 容器出网源地址与授权 host 不一致（当前为 `192.168.1.150`）；先核实实际来源与 `SHOW GRANTS`，经批准调整来源，不放宽为 `%`；同时确认密码一致。 |
| 直连 403 / DNS rebinding | 改绑内网 IP 时需在 `.env` 显式配置 `MYSQL_MCP_ALLOWED_HOSTS`（容器内 `DBHUB_ALLOWED_HOSTS`）为绑定 IP（如 `192.168.1.150`，不写端口），不要用 `*` 关闭保护；只绑 loopback 时本机 URL 用 `127.0.0.1` 或隧道。 |
| 改了 `.env` 但服务行为没变 | 环境变量在容器启动时注入，必须仅重建 `mysql`；命令要带 `--env-file .env -f compose.yaml` 并在部署目录执行。 |
| TOML 改了未生效 | DBHub 支持热重载但改后建议仅重建 `mysql` 并复验 `tools/list`；确认挂载源是 `./mysql/config/dbhub.toml`。 |
| 迁移后仍是旧容器/端口冲突/出现旧 18085 | 旧 `mcp-hub-mysql-150-1`/`mcp-hub-mysql-123-1` 未清理；移除旧容器并确认 compose 只定义 `mysql` 服务 |
| Redis stdio 启动失败/无输出 | 确认 `redis-mcp.sh` 为 755 且 LF 换行；`redis/redis-mcp-*.env` 存在且 0600；镜像 digest 在本地存在（`docker images --digests | grep mcp/redis`）；`docker run --rm -i` 的 stderr 会写入客户端日志，常见为缺 `REDIS_PWD` 或 redis 不可达；不改 Redis 配置 |
| Redis 123 查询失败 | 150 → `192.168.1.123:6379` 不可达（123 的 6379 发布被关闭）、`redis-mcp-123.env` 的 `REDIS_HOST` 写成容器名而非 LAN IP，或口令与 123 容器 `REDIS_PASSWORD` 不一致 |
| 验收不通过 | 记录容器/配置/日志证据，停止扩大修改；按 7.1 或 §6.5.3 回滚；不通过重启 MySQL/Redis 或业务服务掩盖。 |

## 11. 停止与回滚

- 停止服务：`docker compose --env-file .env -f compose.yaml stop mysql`（或 `rm -sf mysql` 移除容器）；不要对日常维护执行整个 hub `down`。
- 停止整个 hub：在 `/home/data/mcp-hub/` 执行 `docker compose --env-file .env -f compose.yaml down`；不执行 `down -v`、不删 MySQL 数据与业务容器。
- 单服务回滚：恢复本次备份的 `compose.yaml`、`mysql/config/dbhub.toml` 与 `.env`，仅重建 `mysql`；Redis stdio 回滚见 §6.5.3（删除 `/home/data/mcp-hub/redis/` 即可，不触碰 Redis 本身）。
- 撤销某节点 source：移除该节点 source 与 `_<node>` 环境变量/映射、重建 `mysql`；在目标节点按批准 `DROP USER`；保留其它节点 source 与 MySQL 数据、其它容器。
- 限制与边界：单 Bearer 令牌覆盖全部 source，没有按节点/用户的细粒度授权；Redis stdio 无白名单，写工具可用（开发环境边界）；DBHub 只读模式与 MySQL 账号权限都不覆盖字段级脱敏；模板默认仅 loopback + SSH 隧道，当前开发测试环境使用内网 HTTP 直连、未配置 HTTPS；不要把服务暴露到不可信网络或生产库。
