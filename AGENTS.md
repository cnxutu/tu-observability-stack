# 工程约束

- 本工程维护可观测性部署定义。当前只有 skywalking/；后续能力按独立部署模块新增。
- 部署 SkyWalking、新机器初始化或恢复部署上下文时，先读 [部署手册](skywalking/DEPLOYMENT.md)；镜像获取失败再按其中指针读取离线传输分支。
- 模块使用自己的 Compose project，业务服务的镜像、启动和 Agent 接入由业务部署工程管理。
- 本地编辑、静态校验不代表获准连接服务器、部署、重启、提交或推送。
- 不提交真实 .env、账号哈希、凭据、Agent 二进制、运行数据或日志。
- 镜像固定版本；升级 OAP/BanyanDB 前核实 API 兼容，不覆盖兼容检查。
- 默认仅 UI 发布 loopback 端口。BanyanDB/OAP 不发布宿主机端口。
- 验证：npm ci --ignore-scripts、npm test、git diff --check。静态验证不需要 Docker daemon，但需要 Docker Compose v2.20+ 与 Node.js 22+。
- 文档用中文；说明配置的作用、前置条件、回滚和证据边界。
