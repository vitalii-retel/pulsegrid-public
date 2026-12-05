# Requirements & Verification Conventions

Standards for authoring technology-independent requirements and verifying behavior across PulseGrid.

- **Requirements (`docs/requirements/*.yaml`):** Authoritative, **technology-independent** behavioral specifications validated by `docs/requirements/schema/requirement.schema.json`.
  - Express rules as observable behaviors, domain invariants, state transitions, security guarantees, and UX contracts — never internal filenames, Prisma method names, or React hook details.
  - `sources` are non-authoritative hints only.
  - Keep new requirements in `status: draft` until implemented and covered by passing tests.
  - Flip a requirement to `status: approved` only when every rule is covered by at least one logical `TEST-*` ID mapped in a `verification.yaml` file.
- **Verification (`docs/requirements/*.verification.yaml`):** Binds logical `TEST-*` IDs to concrete checks in this repository (`vitest`, `jest`, `playwright`, `node-test`, `browser`, or `manual`).
- **Running checks:** Always run `./scripts/verify.sh` locally before committing or pushing (and automatically via `.github/workflows/verify.yml`).
