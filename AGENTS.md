# 工程约束

- 本工程维护可观测性及本地 AI 接入部署定义。当前包含 skywalking/ 与 mcp-hub/；后续能力按独立部署模块新增。
- 部署 SkyWalking 先读 [SkyWalking 部署手册](skywalking/DEPLOYMENT.md)；部署或维护本地 AI 只读 MCP 先读 [MCP Hub 部署手册](mcp-hub/docs/deployment.md)。新机器初始化、恢复部署上下文或镜像获取失败按对应手册执行。
- 本地 AI 只读 MCP 统一部署在 /home/data/mcp-hub/，共用 mcp-hub Compose project、一份 compose.yaml 与一份 0600 .env；每服务使用独立前缀变量、独立令牌与独立端口，按需在 mcp-hub/<service>/ 保存自身配置，不共用令牌。新增或下线服务按 mcp-hub/README.md 清单执行，不预建占位服务或空目录。
- SkyWalking 模块使用自己的 Compose project，业务服务的镜像、启动和 Agent 接入由业务部署工程管理。
- 本地编辑、静态校验不代表获准连接服务器、部署、重启、提交或推送。
- 不提交真实 .env、账号哈希、凭据、Agent 二进制、运行数据或日志。
- 镜像固定版本；升级 OAP/BanyanDB 前核实 API 兼容，不覆盖兼容检查。
- 默认仅 UI/MCP 发布 loopback 端口。BanyanDB/OAP 不发布宿主机端口；MySQL 不新增宿主机端口暴露。
- 验证：npm ci --ignore-scripts、npm test、git diff --check。静态验证不需要 Docker daemon，但需要 Docker Compose v2.20+ 与 Node.js 22+。
- 文档用中文；说明配置的作用、前置条件、回滚和证据边界。
