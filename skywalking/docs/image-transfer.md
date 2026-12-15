# 镜像直拉失败时的离线传输

由 [部署手册](../DEPLOYMENT.md#4-准备镜像) 按需进入。目标是将同版本、同平台镜像准备在目标 Docker daemon；本步骤不启动观测服务。只补缺少的镜像，保留原版本，不借下载失败更换镜像源或关闭 TLS。

## 在可联网工作站准备归档

确认目标平台、工作站可写目录及空间。以下示例为 Linux amd64、OAP 与 BanyanDB；UI 缺失时按环境模板同样处理。设置 archive 目录，遇到已有同名包先检查身份，不静默覆盖。

### 工作站 Docker 引擎可用

在 Bash 中执行；Windows PowerShell 可使用同样的 docker 命令，替换路径变量写法：

~~~bash
skw_images=/已确认的镜像包目录
docker pull --platform linux/amd64 apache/skywalking-oap-server:11.1.0
docker pull --platform linux/amd64 apache/skywalking-banyandb:0.11.0
docker image inspect apache/skywalking-oap-server:11.1.0 --format '{{.Id}} {{.Architecture}} {{json .RepoDigests}}'
docker image inspect apache/skywalking-banyandb:0.11.0 --format '{{.Id}} {{.Architecture}} {{json .RepoDigests}}'
docker save --output "$skw_images/oap-11.1.0.tar" apache/skywalking-oap-server:11.1.0
docker save --output "$skw_images/banyandb-0.11.0.tar" apache/skywalking-banyandb:0.11.0
~~~

pull 使用 Docker 管理的存储，save 的归档才写入指定目录；两处都需空间。每条命令检查退出码，任一失败不传输未完成包。

### 工作站 Docker 引擎不可用

使用 Google [go-containerregistry 官方 release](https://github.com/google/go-containerregistry/releases) 的 crane。已实践版本为 0.22.1。按工作站 OS/CPU 下载工具包及 checksums.txt，用 SHA256 精确匹配对应文件后才解压执行，记录来源、版本及校验结果。

公开镜像使用独立匿名 Docker 配置目录：创建仅含 {"auths":{}} 的 config.json，并通过当前子进程 DOCKER_CONFIG 指向该目录。已有系统凭据助手报 Access denied 时不扫描或复制用户凭据。若工具不继承系统代理，只为当前命令设置经核实的 HTTPS_PROXY/HTTP_PROXY；不修改全局网络或 daemon 配置。

~~~bash
crane pull --platform linux/amd64 --format legacy --cache_path "$skw_images/cache" \
  registry-1.docker.io/apache/skywalking-oap-server:11.1.0 "$skw_images/oap-11.1.0.tar"
crane pull --platform linux/amd64 --format legacy --cache_path "$skw_images/cache" \
  registry-1.docker.io/apache/skywalking-banyandb:0.11.0 "$skw_images/banyandb-0.11.0.tar"
~~~

index.docker.io 连接失败时可以尝试同一官方 registry-1.docker.io。两者都失败则记录网络证据，不无限重试。该分支可以只在文件系统生成 Docker legacy 归档，不需要本地 daemon。

## 校验、传输和导入

1. 本地读取归档 manifest.json，核对 RepoTags、配置 JSON 的 OS/architecture；计算配置 JSON 原始字节的 SHA256，它应等于预期 image ID。不要以 tar 总包哈希冒充镜像 ID。
2. 为每个包记录文件名、字节数、总包 SHA256、原始 RepoTag、预期 image ID；若可获得来源 manifest digest 同时记录。可用 tar -xOf 读取，避免整体解压占用空间。
3. 目标目录例如部署根的 downloads/，先确认真实路径、无越界符号链接、空间和同名包状态；授权后创建目录并 SCP 传输。
4. 目标计算相同归档的 SHA256 与字节数，必须与工作站一致。Linux 使用 sha256sum，PowerShell 使用 Get-FileHash -Algorithm SHA256。任一不一致停止导入。
5. 导入并核对原始标签 image ID：

~~~bash
docker load --input /部署根/downloads/oap-11.1.0.tar
docker load --input /部署根/downloads/banyandb-0.11.0.tar
~~~

crane 使用显式 Registry 时，load 产生的标签带 registry-1.docker.io 前缀。预期标准标签不存在时补齐：

~~~bash
docker tag registry-1.docker.io/apache/skywalking-oap-server:11.1.0 apache/skywalking-oap-server:11.1.0
docker tag registry-1.docker.io/apache/skywalking-banyandb:0.11.0 apache/skywalking-banyandb:0.11.0
~~~

先检查已有标准标签：不存在才添加，已指向相同 ID 可复用，指向不同 ID 时停止并核实，不能覆盖未知镜像。普通 docker save/load 使用标准标签时无需补前缀标签。

完成条件：模板三个标签均可被目标 image inspect 找到，OS/CPU 匹配，ID 与来源配置一致，传输哈希一致。返回主手册启动时使用 --pull never，避免再次尝试网络下载。归档和缓存保留到人工确认可清理，不执行镜像 prune。
