<!--
Sync Impact Report (temporary: remove before committing)
- Version change: none (blank template) → 1.0.0
- Modified principles: none (first version)
- Added sections: Core Principles I–VI, Additional Constraints, Development Workflow, Governance
- Removed sections: none
- Not taken from repo docs, supplied by Spec Kit or needed to make linking work:
  the versioning policy, and "the linked document wins" under Governance
- Follow-up TODOs: none
-->

# Formbricks Constitution

This document points to the rules this repository already has. It adds none of its own. Each
principle names the topic and links its source. Read the linked sections that apply to a change
before planning, analyzing or implementing it, because the summaries here are not complete.

## Core Principles

### I. Build on Existing Patterns

New work MUST follow
[Existing Patterns](../../CODING_STANDARDS.md#existing-patterns): find the feature that already
does something similar and build the new one the same way. UI work MUST start from the component map
in [ui-components.md](../../docs/agents/ui-components.md).

### II. API Boundaries

Endpoints MUST follow [API Design](../../CODING_STANDARDS.md#api-design) and
[Architecture & Patterns](../../AGENTS.md#architecture--patterns), which cover internal and public
routes, the ban on server actions, and compatibility for released shapes. API v3 schema changes MUST
also follow [API v3](../../AGENTS.md#api-v3).

### III. Security and Tenant Isolation

Changes MUST follow [Security](../../CODING_STANDARDS.md#security),
[Input Limits](../../CODING_STANDARDS.md#input-limits),
[Errors](../../CODING_STANDARDS.md#errors) and the tenancy rules in
[Database & Prisma Performance](../../CODING_STANDARDS.md#database--prisma-performance). File
handling MUST follow
[File Uploads and Downloads](../../CODING_STANDARDS.md#file-uploads-and-downloads).

### IV. Tests at the Right Level

Tests MUST follow [Testing Guidelines](../../CODING_STANDARDS.md#testing-guidelines): prove each
behavior at the cheapest level that can fail on it, and see every new test go red. Task lists MUST
take their test types from the level table there, including the cases where no automated test is
wanted.

### V. Performance Is Reviewed in the Diff

Data access, loops over tenant data, and AI or embedding work MUST be checked against
[Performance in Review](../../CODING_STANDARDS.md#performance-in-review),
[Database & Prisma Performance](../../CODING_STANDARDS.md#database--prisma-performance) and
[Caching](../../CODING_STANDARDS.md#caching).

### VI. Shared Language and Translated Text

Specs, code and user-facing text MUST use the terms in [GLOSSARY.md](../../GLOSSARY.md), as
described in [domain.md](../../docs/agents/domain.md). User-facing text MUST follow
[i18n](../../AGENTS.md#i18n-internationalization), and dates MUST follow
[Date and Time Rendering](../../CODING_STANDARDS.md#date-and-time-rendering).

## Additional Constraints

These apply only when a change touches the area:

| Area | Source |
| --- | --- |
| Workspace packages, shared dependencies, build configuration | [monorepo-builds.md](../../docs/agents/monorepo-builds.md) |
| Environment variables and migrations | [Environment Variables](../../AGENTS.md#environment-variables), [self-hosting-config.md](../../docs/agents/self-hosting-config.md) |
| Code that runs inside customer pages | [Survey Bundles](../../CODING_STANDARDS.md#survey-bundles) |
| LLM calls, embeddings and MCP tools | [ai-code.mdx](../../docs/development/technical-handbook/ai-code.mdx), [mcp-server.mdx](../../docs/development/technical-handbook/mcp-server.mdx) |
| Next.js behavior | [Next.js Documentation](../../AGENTS.md#nextjs-documentation) |
| Storybook stories | [Storybook](../../CODING_STANDARDS.md#storybook) |
| Published documentation | [Documentation](../../CODING_STANDARDS.md#documentation-mintlify-mdx) |
| Workflows and shared actions | [GitHub Actions](../../CODING_STANDARDS.md#github-actions) |

## Development Workflow

- **Plan:** read the standards that
  [Coding Standards in AGENTS.md](../../AGENTS.md#coding-standards) names for planning, and the
  [ADRs](../../docs/adr/) for the area.
- **Split:** plans and task lists MUST follow
  [Splitting a feature into pull requests](../../docs/agents/pull-requests.md#splitting-a-feature-into-pull-requests).
- **Build and check:** use the commands in
  [Build, Test & Development Commands](../../AGENTS.md#build-test--development-commands).
- **Review:** changes are held to [The Review Gate](../../CODING_STANDARDS.md#the-review-gate) and
  the [Quality Checklist](../../CODING_STANDARDS.md#quality-checklist).
- **Commit and open a PR:** follow
  [Commit & Pull Request Guidelines](../../AGENTS.md#commit--pull-request-guidelines) and
  [pull-requests.md](../../docs/agents/pull-requests.md).

## Governance

- **Precedence:** if this document and a linked source disagree, the linked source wins and this
  document is corrected. Where an ADR decides otherwise for its area, the ADR wins over
  [CODING_STANDARDS.md](../../CODING_STANDARDS.md).
- **Amendments:** change a rule in its source document, not here. Amend this file with
  `/speckit-constitution` when a source is added, moved or removed.
- **Versioning:** MAJOR for removing or redefining a principle, MINOR for adding a principle or
  section, PATCH for wording and link fixes.
- **Compliance:** the Constitution Check in each plan and `/speckit-analyze` compare work with the
  linked sources. Code review applies them through
  [The Review Gate](../../CODING_STANDARDS.md#the-review-gate).

**Version**: 1.1.0 | **Ratified**: 2026-12-25 | **Last Amended**: 2026-12-27
