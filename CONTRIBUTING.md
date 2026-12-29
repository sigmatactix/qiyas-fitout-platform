# Contributing to Qiyas

Thank you for contributing to `qiyas-fitout-platform`!

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `11.x` (managed via `packageManager` in `package.json`)
- **Docker** (optional, for running `laya-serve` and PostgreSQL 17 locally)

## Local Setup

```powershell
git clone https://github.com/sigmatactix/qiyas-fitout-platform.git
cd qiyas-fitout-platform
pnpm install
Copy-Item .env.example .env
pnpm dev
```

## Pull Request Workflow

1. Create a feature branch from `main` (e.g., `feat/boq-wastage-rules` or `fix/pdf-layout`).
2. Keep changes scoped and atomic. If you modify `packages/shared`, verify both `apps/api` and `apps/web`.
3. Run all verification checks before pushing:

```powershell
pnpm typecheck
pnpm test
pnpm build
```

4. Open a Pull Request using the repository PR template and link any relevant issue.

## Code Conventions

- Never commit `.env` files, API keys, credentials, or local `data/` directories.
- Maintain strict TypeScript types and Zod schema validation at API boundaries.
- Preserve existing RBAC, tenant-scoping, and audit logging invariants.
