# WorshipSphere auth email templates (PREPARED, NOT APPLIED)

Drafts for Supabase Auth emails. Nothing here is wired into `supabase/config.toml` or the production project.
Pasting them into Dashboard > Authentication > Emails is a separate production change that needs explicit approval.

| File | Dashboard template | Suggested subject |
|---|---|---|
| confirmation.html | Confirm sign up | Confirm your email for WorshipSphere |
| invite.html | Invite user | You have been invited to WorshipSphere |
| magic_link.html | Magic link | Your WorshipSphere sign-in link |
| recovery.html | Reset password | Reset your WorshipSphere password |
| email_change.html | Change email address | Confirm your new WorshipSphere email |
| reauthentication.html | Reauthentication | Your WorshipSphere confirmation code |

Design: inline CSS and table layout (email clients ignore stylesheets), no images and no external requests, so the brand shows even when images are blocked.
The wordmark is text on navy (#0b2745) with a turquoise (#22d3ee) "Sphere". Only Supabase variables are used:
`{{ .ConfirmationURL }}`, `{{ .NewEmail }}`, `{{ .Token }}`. No secrets and no hard-coded domain, so they work on any domain.
The app does not currently use the recovery or magic-link flows; those two are included for completeness.
To show "WorshipSphere" as the sender name, custom SMTP must be configured (Authentication > SMTP Settings); the default sender cannot be renamed.
