# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` (`main`) | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in **Qiyas**, please **do not** open a public GitHub issue.

Instead, report it responsibly by contacting the maintainers directly through GitHub private vulnerability reporting (Security Advisories) or by reaching out to the **Sigma Tactix** engineering team.

Please include:
- A clear description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof-of-concept
- Any suggested remediation if known

## Operational Security Notes

- **Secrets:** Never commit `.env`, `COOKIE_SECRET`, `STORAGE_SIGNING_SECRET`, or database credentials. Use `.env.example` as a template only.
- **Demo Accounts:** `SEED_DEMO_DATA=true` is for local development only and must be disabled in staging/production environments.
- **Multi-Tenant & RBAC:** All API endpoints enforce session authentication and role-based access control; internal margin data is strictly gated from non-authorized roles.
