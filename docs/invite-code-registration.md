# 注册方式与邀请码

BaseForge 支持三种注册模式，由系统管理员在「用户管理」中切换：

| 模式 | 行为 |
| --- | --- |
| 公开注册 `open` | 保持旧版行为，任何访问登录页的人都可以创建普通账号 |
| 邀请码注册 `invite` | 注册时必须填写有效邀请码；没有邀请码不能创建账号 |
| 关闭注册 `closed` | 不再允许自助注册，只能由管理员在用户管理中创建账号 |

> 空数据库的第一个用户始终可以注册并自动成为管理员，不受当前模式限制；这是新部署的引导路径。

## 管理员操作

1. 打开「设置 → 用户管理」；
2. 在「注册方式」里选择 `公开注册` / `邀请码注册` / `关闭注册`；
3. 选择「邀请码注册」后，点击「生成邀请码」：
   - 备注：仅用于管理员识别，例如“给 Alice”；
   - 可使用次数：默认 1，最多 1000；
   - 过期时间：可选，留空表示长期有效；
4. 生成后立即复制明文邀请码。关闭弹窗后只能看到前缀，不能再次查看完整邀请码；
5. 在「管理邀请码」中查看使用次数、过期时间和撤销状态。

## 安全设计

- 数据库只保存邀请码的 SHA-256，不保存明文；即使数据库或备份泄露，也不能直接用于注册。
- 邀请码注册与用户创建在同一个数据库事务里：并发抢最后一个名额时，只有一个请求成功；失败的一方不会留下账号或已扣减的次数。
- 已撤销、已过期、已用完的邀请码统一返回无效，不区分具体原因。
- 旧客户端只认识 `allowRegistration` 布尔值：邀请码模式对旧客户端显示为“注册已关闭”，避免旧表单绕过邀请码提示。
- 管理接口全部要求系统管理员；注册邀请码的创建/撤销会写入审计日志。

## HTTP API

公开：

```http
GET  /api/auth/register/config
POST /api/auth/register
```

`GET /api/auth/register/config` 返回：

```json
{
  "allowRegistration": false,
  "registrationMode": "invite",
  "userCount": 7,
  "hasUsers": true
}
```

`POST /api/auth/register` 在邀请码模式下额外接受：

```json
{
  "username": "alice",
  "password": "********",
  "inviteCode": "bfi_xxx"
}
```

管理员：

```http
GET    /api/users/registration-invites
POST   /api/users/registration-invites
DELETE /api/users/registration-invites/:id
```

创建请求：

```json
{
  "label": "给 Alice",
  "maxUses": 1,
  "expiresAt": "2026-12-31T23:59:59.000Z"
}
```

创建响应里的 `code` 只返回一次。

## 数据库迁移

新增 schema v143 `registration-invites`，创建 `registration_invites` 表。旧库升级时会自动应用；备份恢复沿用现有整库备份流程。
