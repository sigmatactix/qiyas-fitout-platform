# Repository Architecture Strategy

This repository follows a **monorepo** strategy powered by `pnpm` workspaces (`apps/*` and `packages/*`), aligned with the GitHub Well-Architected Repository Architecture recommendations.

## Why Monorepo?

1. **Atomic Cross-Layer Changes:** Survey checklists, BOQ calculation rules, and Zod validation schemas live in `packages/shared` (`@qiyas/shared`) and are consumed directly by both `apps/api` (`@qiyas/api`) and `apps/web` (`@qiyas/web`). Breaking contract changes are caught immediately at compile time across the entire stack.
2. **Unified Tooling & Governance:** A single TypeScript baseline (`tsconfig.base.json`), consistent `vitest` test execution, and shared CI workflows prevent configuration drift between backend and frontend teams.
3. **Zero-Friction Local Onboarding:** Developers can run `pnpm install && pnpm dev` from the root with embedded PGlite and deterministic AI fallbacks, without orchestrating multiple repositories.

## Workspace Dependency Graph

```text
@qiyas/api  ──┐
              ├──▶ @qiyas/shared
@qiyas/web  ──┘
```

- **`packages/shared`**: Pure TypeScript library containing Zod schemas, domain models, and shared estimation utilities. Must be built before `api` and `web` typecheck or bundle.
- **`apps/api`**: Hono HTTP API, Drizzle ORM database layer (PGlite / PostgreSQL), RBAC/session auth, Laya AI integration, and PDF rendering service.
- **`apps/web`**: React 19 + Vite SPA with offline IndexedDB survey queueing, Three.js 3D/visualizers, and dual-level proposal views.

## Scaling & Maintenance Guardrails

- **Selective CI Execution:** `.github/workflows/ci.yml` uses `paths-ignore` for documentation-only updates (`*.md`, `docs/**`) to avoid unnecessary build cycles.
- **Artifact Hygiene:** Large runtime data (`data/`), build outputs (`dist/`), dependencies (`node_modules/`), and environment secrets (`.env*`) are excluded via `.gitignore`.
- **Ownership:** `.github/CODEOWNERS` defines clear review ownership across root config, shared packages, API, and web packages.
