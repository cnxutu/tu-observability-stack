# 工程约束

- 本工程维护可观测性及本地 AI 接入部署定义。当前包含 skywalking/ 与 mcp-hub/；后续能力按独立部署模块新增。
- 部署 SkyWalking 先读 [SkyWalking 部署手册](skywalking/DEPLOYMENT.md)；部署或维护本地 AI 只读 MCP 先读 [MCP Hub 部署手册](mcp-hub/docs/deployment.md)。新机器初始化、恢复部署上下文或镜像获取失败按对应手册执行。
- 本地 AI 只读 MCP 统一部署在 /home/data/mcp-hub/，共用 mcp-hub Compose project、一份 compose.yaml 与一份 0600 .env；当前常驻服务 mysql 为单 DBHub 容器同时承载 150 与 123 两个 MySQL 节点（source id 与工具名以 `_150`/`_123` 后缀区分节点，单端口 18084、单令牌）。环境变量 `MYSQL_MCP_*` 为服务公共项，节点凭据用 `MYSQL_MCP_DB_<NODE>_*`，各节点独立只读账号与口令；配置按需放在 mcp-hub/<service>/。同机目标走 external 网络，跨主机目标经已有 LAN 发布访问，不新增中间件宿主机端口暴露。后续新增/下线按 mcp-hub/README.md 清单执行，不预建占位服务或空目录。
- Redis MCP（redis-150 / redis-123）先用上游现成镜像 stdio 形态跑通：mcp-hub/redis/redis-mcp.sh 由客户端经 SSH 按会话拉起容器，无常驻 compose 服务、无宿主机端口、无令牌；镜像 192.168.1.156:54083/mcp/redis 按 digest 固定，连接参数在目标机 0600 的 redis-mcp-{150,123}.env（不入 Git）。该形态无工具白名单（53 个工具含写工具），为开发环境边界，不指向生产；详见 mcp-hub/docs/deployment.md §6.5。
- SkyWalking 模块使用自己的 Compose project，业务服务的镜像、启动和 Agent 接入由业务部署工程管理。
- 本地编辑、静态校验不代表获准连接服务器、部署、重启、提交或推送。
- 不提交真实 .env、账号哈希、凭据、Agent 二进制、运行数据或日志。
- 镜像固定版本；升级 OAP/BanyanDB 前核实 API 兼容，不覆盖兼容检查。
- 模板默认仅 UI/MCP 发布 loopback 端口；当前开发测试环境经授权改为内网 IP 直连（DBHub 设置 `MYSQL_MCP_BIND_IP=192.168.1.150` 与 `MYSQL_MCP_ALLOWED_HOSTS=192.168.1.150`，SkyWalking 设置 `UI_BIND_IP=192.168.1.150`）。BanyanDB/OAP 不发布宿主机端口；MySQL 3306 不新增宿主机端口暴露；不要把内网直连入口暴露到不可信网络或生产库。
- 验证：npm ci --ignore-scripts、npm test、git diff --check。静态验证不需要 Docker daemon，但需要 Docker Compose v2.20+ 与 Node.js 22+。
- 文档用中文；说明配置的作用、前置条件、回滚和证据边界。
