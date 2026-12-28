# Email Templates Reference

> Generated on 2026-12-28T22:34:08.807Z — 2 template version(s) found.

## Quick Index

| Name | Version | Status | Variables |
| :--- | :---: | :---: | :--- |
| `account_activation` | v1 | Active | `challenge_id`, `expires_in`, `otp`, `user_name`, `verification_url`, `year` |
| `workspace_invitation` | v1 | Active | `expires_in`, `invite_url`, `owner_name`, `role`, `user_name`, `workspace_description`, `workspace_name`, `year` |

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
