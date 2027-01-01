-- Migration: seed_email_templates
-- Seeds the initial active versions of account_activation and workspace_invitation templates.

BEGIN;

INSERT INTO public.email_templates (
  name,
  version,
  subject,
  html_content,
  text_content,
  schema,
  is_active,
  description
)
VALUES
  (
    'account_activation',
    1,
    'Activate your Nexus Platform account — Verification Code',
    $html$<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Activate your Nexus Platform account</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#0f172a;padding:24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <div style="font-size:18px;font-weight:700;letter-spacing:0.5px;color:#ffffff;">NEXUS PLATFORM</div>
                    <div style="font-size:11px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;margin-top:4px;">Butt Networks • Internal Operations</div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#1e293b;border:1px solid #334155;font-size:11px;font-weight:600;color:#cbd5e1;letter-spacing:0.6px;text-transform:uppercase;">Activation</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 32px 28px 32px;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:700;color:#0f172a;">Verify and activate your account</h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">Hi {{user_name}},</p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">Your workspace profile on <strong>Nexus Platform</strong> has been provisioned. To complete initial activation and connect your operations access, use the verification button below or enter your one-time passcode when prompted.</p>

              <!-- OTP Box -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;margin-bottom:24px;">
                <tr>
                  <td align="center" style="padding:22px 20px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#64748b;margin-bottom:10px;">One-Time Verification Code</div>
                    <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#0f172a;line-height:1.2;">{{otp}}</div>
                    <div style="font-size:12px;color:#64748b;margin-top:10px;">This code expires in <strong>{{expires_in}}</strong>. Do not share it with anyone.</div>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
                <tr>
                  <td align="center">
                    <a href="{{verification_url}}" target="_blank" style="display:inline-block;background-color:#2563eb;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;padding:14px 32px;border-radius:8px;">Activate Nexus Account</a>
                  </td>
                </tr>
              </table>

              <!-- Fallback URL & Challenge ID -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e2e8f0;padding-top:20px;">
                <tr>
                  <td>
                    <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#64748b;">If the button above does not work, copy and paste this verification link into your browser:</p>
                    <p style="margin:0 0 14px 0;font-size:12px;line-height:1.5;word-break:break-all;"><a href="{{verification_url}}" target="_blank" style="color:#2563eb;text-decoration:underline;">{{verification_url}}</a></p>
                    <p style="margin:0;font-size:12px;color:#64748b;">Challenge Reference: <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;color:#334155;background-color:#f1f5f9;padding:2px 6px;border-radius:4px;">{{challenge_id}}</span></p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 32px;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#64748b;">If you did not expect this activation email, you can safely ignore it or contact Butt Networks Operations Support.</p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">© {{year}} Butt Networks • Nexus Platform • Modular Internal Operations</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>$html$,
    $text$NEXUS PLATFORM — Butt Networks Internal Operations

Verify and activate your account

Hi {{user_name}},

Your workspace profile on Nexus Platform has been provisioned. To complete initial activation and connect your operations access, open the verification link below and enter your one-time passcode.

One-Time Verification Code: {{otp}}
(Expires in {{expires_in}}. Do not share this code with anyone.)

Activate your account:
{{verification_url}}

Challenge Reference: {{challenge_id}}

If you did not expect this activation email, you can safely ignore it or contact Butt Networks Operations Support.

© {{year}} Butt Networks • Nexus Platform$text$,
    $json${
  "user_name": {
    "type": "string",
    "label": "User Name",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "otp": {
    "type": "string",
    "label": "One-Time Passcode",
    "required": true,
    "trim": true,
    "pattern": "^\\d{6}$"
  },
  "expires_in": {
    "type": "string",
    "label": "Expiration Window",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "verification_url": {
    "type": "url",
    "label": "Verification URL",
    "required": true
  },
  "challenge_id": {
    "type": "string",
    "label": "Challenge ID",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "year": {
    "type": "digits",
    "label": "Copyright Year",
    "required": true,
    "integer": true,
    "min": 2020,
    "max": 2100
  }
}$json$::jsonb,
    true,
    'Initial account activation and verification email for Butt Networks Nexus Platform, containing the app verification URL (with challengeId) and one-time passcode (OTP).'
  ),
  (
    'workspace_invitation',
    1,
    'You''re invited to join {{workspace_name}} on Nexus Platform',
    $html$<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Workspace Invitation — Nexus Platform</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#0f172a;padding:24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <div style="font-size:18px;font-weight:700;letter-spacing:0.5px;color:#ffffff;">NEXUS PLATFORM</div>
                    <div style="font-size:11px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;margin-top:4px;">Butt Networks • Internal Operations</div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#1e293b;border:1px solid #334155;font-size:11px;font-weight:600;color:#cbd5e1;letter-spacing:0.6px;text-transform:uppercase;">Invitation</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 32px 28px 32px;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:700;color:#0f172a;">You've been invited to a workspace</h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">Hi {{user_name}},</p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;"><strong>{{owner_name}}</strong> has invited you to collaborate in the <strong>{{workspace_name}}</strong> workspace on <strong>Nexus Platform</strong>.</p>

              <!-- Workspace Summary Card -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;margin-bottom:24px;">
                <tr>
                  <td style="padding:20px 22px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#64748b;margin-bottom:6px;">Workspace</div>
                    <div style="font-size:18px;font-weight:700;color:#0f172a;line-height:1.3;">{{workspace_name}}</div>
                    <p style="margin:6px 0 0 0;font-size:13px;line-height:1.5;color:#475569;">{{workspace_description}}</p>

                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;padding-top:14px;border-top:1px solid #e2e8f0;">
                      <tr>
                        <td align="left" style="vertical-align:middle;font-size:13px;color:#475569;">
                          <span style="color:#64748b;">Workspace Owner:</span> <strong style="color:#0f172a;">{{owner_name}}</strong>
                        </td>
                        <td align="right" style="vertical-align:middle;">
                          <span style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#eff6ff;border:1px solid #bfdbfe;font-size:12px;font-weight:600;color:#1d4ed8;">Role: {{role}}</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
                <tr>
                  <td align="center">
                    <a href="{{invite_url}}" target="_blank" style="display:inline-block;background-color:#2563eb;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;padding:14px 32px;border-radius:8px;">Accept Invitation & Open Workspace</a>
                  </td>
                </tr>
              </table>

              <!-- Fallback URL -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e2e8f0;padding-top:20px;">
                <tr>
                  <td>
                    <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#64748b;">If the button above does not work, copy and paste this invitation link into your browser:</p>
                    <p style="margin:0 0 10px 0;font-size:12px;line-height:1.5;word-break:break-all;"><a href="{{invite_url}}" target="_blank" style="color:#2563eb;text-decoration:underline;">{{invite_url}}</a></p>
                    <p style="margin:0;font-size:12px;color:#64748b;">This invitation expires in <strong>{{expires_in}}</strong>.</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 32px;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#64748b;">If you were not expecting this invitation, you can safely ignore this email or contact {{owner_name}}.</p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">© {{year}} Butt Networks • Nexus Platform • Modular Internal Operations</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>$html$,
    $text$NEXUS PLATFORM — Butt Networks Internal Operations

You've been invited to a workspace

Hi {{user_name}},

{{owner_name}} has invited you to collaborate in the {{workspace_name}} workspace on Nexus Platform.

Workspace: {{workspace_name}}
{{workspace_description}}
Workspace Owner: {{owner_name}}
Assigned Role: {{role}}

Accept your invitation:
{{invite_url}}

This invitation expires in {{expires_in}}.

If you were not expecting this invitation, you can safely ignore this email or contact {{owner_name}}.

© {{year}} Butt Networks • Nexus Platform$text$,
    $json${
  "user_name": {
    "type": "string",
    "label": "User Name",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "owner_name": {
    "type": "string",
    "label": "Workspace Owner Name",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "workspace_name": {
    "type": "string",
    "label": "Workspace Name",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "workspace_description": {
    "type": "textarea",
    "label": "Workspace Description",
    "required": false,
    "trim": true
  },
  "role": {
    "type": "string",
    "label": "Assigned Role",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "invite_url": {
    "type": "url",
    "label": "Invitation URL",
    "required": true
  },
  "expires_in": {
    "type": "string",
    "label": "Expiration Window",
    "required": true,
    "trim": true,
    "minLength": 1
  },
  "year": {
    "type": "digits",
    "label": "Copyright Year",
    "required": true,
    "integer": true,
    "min": 2020,
    "max": 2100
  }
}$json$::jsonb,
    true,
    'Workspace invitation email for Butt Networks Nexus Platform, including workspace name, optional description, assigned user role, workspace owner, and invitation URL.'
  )
ON CONFLICT (name, version) DO NOTHING;

COMMIT;