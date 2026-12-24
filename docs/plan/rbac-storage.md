以“PG/MySQL 为生产集中存储、SQLite 为显式单机后端、保留环境变量兼容模式”为目标的可执行计划。

## 目标与决策

新增动态 RBAC 存储层，支持：

- `postgres`、`mysql`：生产多实例部署。
- `sqlite`：单实例、开发或边缘部署。
- `env`：维持当前 `LOGIN_PERMISSIONS_*` 行为，作为升级兼容模式。

不实现“PG/MySQL 连接失败自动降级 SQLite”；显式选择的后端初始化失败即拒绝启动。

建议新增配置：

```env
RBAC_STORAGE_ENGINE=env # env | postgres | mysql | sqlite

# PG/MySQL
RBAC_STORAGE_SERVER=
RBAC_STORAGE_PORT=
RBAC_STORAGE_DATABASE=
RBAC_STORAGE_USER=
RBAC_STORAGE_PASSWORD=
RBAC_STORAGE_SSL=

# SQLite
RBAC_STORAGE_FILE=/data/dbgate-rbac.sqlite
```

## 实施步骤

1. 定义存储接口

新增 `RbacRepository`，统一提供：

```js
initialize()
getUserByExternalLogin(login)
getEffectivePermissions(userId)
getConnectionPermissions(userId)
getDatabasePermissions(userId)
getTablePermissions(userId)
getFilePermissions(userId)
getPermissionVersion(userId)
```

有效权限由以下数据合并：

- 用户直接权限：`user_permissions` 等。
- 用户关联角色：`user_roles`。
- 角色权限：`role_permissions`、`role_connections`、`role_databases`、`role_tables`、`role_files`。
- 固定角色：匿名、已登录用户、超级管理员。

先明确冲突规则：建议“更具体规则优先；同等具体度时 deny 优先”，并写成纯函数单测。

2. 建立数据库迁移

以现有 [storageModel.js](/C:/src/dbgate/packages/api/src/storageModel.js:985) 为数据模型依据，新增数据库无关的 migration 文件，不修改 `storageModel.js`。

至少覆盖：

- `users`、`roles`、`user_roles`
- 用户及角色的通用权限表
- 连接、数据库、表、文件权限表
- 管理员初始用户/角色
- `schema_version`
- `permission_version` 或 `updated_at`

为 PG、MySQL 和 SQLite 分别处理：

- 自增 ID / identity 语法；
- 外键和级联删除；
- 必要的 `(user_id)`、`(role_id)`、关联表联合索引；
- SQLite 的 `PRAGMA foreign_keys=ON`、WAL 和 `busy_timeout`。

3. 实现三个 Repository

- `EnvRbacRepository`：封装当前环境变量读取，确保行为不变。
- `SqlRbacRepository`：放置共享查询、权限聚合和事务逻辑。
- `PostgresRbacRepository`、`MysqlRbacRepository`、`SqliteRbacRepository`：仅负责连接、参数占位符和方言差异。

启动阶段按 `RBAC_STORAGE_ENGINE` 创建 Repository：

- `env`：不连数据库。
- `postgres/mysql/sqlite`：先连接、执行迁移、校验初始管理员；任一失败立即退出。
- 不允许依赖“数据库连接失败”来改变后端选择。

4. 接入认证和授权

新增 `StorageRbacAuthProvider`，实现当前基类已有的授权接口：

- `getCurrentPermissions`
- `checkCurrentConnectionPermission`
- `getCurrentDatabasePermissions`
- `getCurrentTablePermissions`
- `getCurrentFilePermissions`

OAuth 保持认证职责不变：

- OAuth 回调得到 `login` 和可选 `groups`。
- 使用规范化后的 `login` 查询 SQLite/PG/MySQL 中的用户。
- 查不到用户时默认拒绝，或由明确配置决定是否赋予 `logged-user`。
- 不在 RBAC 库保存 OAuth 密码或 access token。
- 可选增加 `oauth_group_role_mappings`，实现 IdP group → 本地 role 映射。

将 Provider 注册到 [authProvider.js](/C:/src/dbgate/packages/api/src/auth/authProvider.js:357)，保证环境变量模式仍使用原 Provider。

5. 权限缓存与即时生效

JWT 仅保存登录身份，不能固化权限。

- 每个请求读取权限，或按 `user.permission_version` 做短 TTL 缓存。
- 用户、角色、关联关系或权限修改后，在同一事务中递增受影响用户的版本。
- 请求发现版本变化时重建有效权限。
- 用户被禁用/删除后立即拒绝新请求；若要求强制踢出，再增加服务端 token/session 版本。

6. 管理 API 与前端

新增只允许超级管理员执行的用户、角色与权限管理 API：

- 用户启停、外部登录名绑定；
- 角色增删改；
- 用户—角色分配；
- 连接、数据库、表、文件和通用权限规则配置；
- 权限变更审计日志。

前端使用现有 Svelte 4 规范，并为新增交互添加 `data-testid`。权限变更表格采用单一主导航方式，不同时叠加分页与连续滚动。

7. 测试与验收

单元测试：

- 环境变量模式行为回归。
- OAuth 用户映射至本地角色。
- 用户权限与多角色权限合并。
- allow/deny、通配符、数据库/表规则优先级。
- 缓存失效、禁用用户、初始化失败。

集成测试矩阵：

| 后端 | 单实例 | 并发写入 | OAuth 登录 | 权限修改后立即生效 |
|---|---:|---:|---:|---:|
| SQLite | 是 | 有限并验证锁等待 | 是 | 是 |
| PostgreSQL | 是 | 是 | 是 | 是 |
| MySQL | 是 | 是 | 是 | 是 |

部署验收：

- PG/MySQL 无法连接时进程不启动。
- SQLite 文件路径不可写、迁移失败时进程不启动。
- SQLite 配置仅用于一个 API 实例和本地持久卷；禁止共享 SMB/NFS 卷。
- 多副本仅允许 PG/MySQL。

8. 发布与迁移

- 第一个版本默认 `RBAC_STORAGE_ENGINE=env`，不改变现网。
- 提供导入工具，将 `LOGIN_PERMISSIONS_<user>` 转为用户直接权限或初始角色。
- 先在 SQLite 单实例环境验证，再在 PostgreSQL/MySQL staging 验证。
- 生产切换前备份 RBAC 库；回滚只允许切回 `env` 或恢复同一份集中库，不能自动创建新的本地 SQLite 权限库。

完成标志：OAuth 用户可从任一种已选存储后端获取动态角色与权限；PG/MySQL 支持多实例一致授权；SQLite 仅以显式单机模式运行；原环境变量部署无行为变化。

```sh
"docker run --rm -d --name dbgate-rbac-test-pg-20260909 -p 127.0.0.1:55439:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_DB=rbac_test -e POSTGRES_USER=rbac_test -e POSTGRES_PASSWORD=rbac_test_only postgres:15-alpine"'
```