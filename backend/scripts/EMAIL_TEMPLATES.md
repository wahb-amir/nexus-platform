# Email Templates Reference

> Generated on 2026-12-20T09:26:35.200Z — 6 template version(s) found.

## Quick Index

| Name                      | Version | Status | Variables                                                                                                        |
| :------------------------ | :-----: | :----: | :--------------------------------------------------------------------------------------------------------------- |
| `account_activation`      |   v1    | Active | `challenge_id`, `expires_in`, `otp`, `user_name`, `verification_url`, `year`                                     |
| `test_html_email`         |   v1    | Active | `name`                                                                                                           |
| `test_styled_order_email` |   v1    | Active | `actionUrl`                                                                                                      |
| `test_text_email`         |   v1    | Active | `name`                                                                                                           |
| `test_welcome_email`      |   v1    | Active | `name`                                                                                                           |
| `workspace_invitation`    |   v1    | Active | `expires_in`, `invite_url`, `owner_name`, `role`, `user_name`, `workspace_description`, `workspace_name`, `year` |

---

## `account_activation`

### Version 1 (Active)

- **Template ID:** `3b8bf982-212a-4380-a192-2213a8d432cf`
- **Subject:** `Activate your Nexus Platform account — Verification Code`
- **Variables (6):** `challenge_id`, `expires_in`, `otp`, `user_name`, `verification_url`, `year`

**Example payload:**

```json
{
  "challenge_id": "<challenge_id>",
  "expires_in": "<expires_in>",
  "otp": "<otp>",
  "user_name": "<user_name>",
  "verification_url": "<verification_url>",
  "year": "<year>"
}
```

## `test_html_email`

### Version 1 (Active)

- **Template ID:** `becfd35d-41c7-4856-ad7f-1937232a7f76`
- **Subject:** `HTML Test for {{name}}`
- **Variables (1):** `name`

**Example payload:**

```json
{
  "name": "<name>"
}
```

## `test_styled_order_email`

### Version 1 (Active)

- **Template ID:** `969bc05d-145c-4d55-ae83-37c0fc61612d`
- **Subject:** `Order {{order.id}} Confirmed for {{user.firstName}}`
- **Variables (1):** `actionUrl`

**Example payload:**

```json
{
  "actionUrl": "<actionUrl>"
}
```

## `test_text_email`

### Version 1 (Active)

- **Template ID:** `fe20c9b4-3324-4e42-b7ff-28df66a93b21`
- **Subject:** `Plain Text Test for {{name}}`
- **Variables (1):** `name`

**Example payload:**

```json
{
  "name": "<name>"
}
```

## `test_welcome_email`

### Version 1 (Active)

- **Template ID:** `be604b5a-e167-482f-9759-7615705175f5`
- **Subject:** `Welcome to Nexus - Test Email`
- **Variables (1):** `name`

**Example payload:**

```json
{
  "name": "<name>"
}
```

## `workspace_invitation`

### Version 1 (Active)

- **Template ID:** `a39854fd-530b-47d0-86ff-caa9447fa725`
- **Subject:** `You're invited to join {{workspace_name}} on Nexus Platform`
- **Variables (8):** `expires_in`, `invite_url`, `owner_name`, `role`, `user_name`, `workspace_description`, `workspace_name`, `year`

**Example payload:**

```json
{
  "expires_in": "<expires_in>",
  "invite_url": "<invite_url>",
  "owner_name": "<owner_name>",
  "role": "<role>",
  "user_name": "<user_name>",
  "workspace_description": "<workspace_description>",
  "workspace_name": "<workspace_name>",
  "year": "<year>"
}
```
