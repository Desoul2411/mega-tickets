---
id: NNN
slug: feature-slug
title: Feature title
status: draft # draft | approved | planned | implemented | done
services: [] # affected packages, e.g. [auth-service, contracts]
created: YYYY-MM-DD
---

# NNN: Feature title

## Context

Why we need this, what problem it solves. Links to PRD/ADRs.

## Goals

- ...

## Non-goals

- ... (explicitly: what we do NOT do in this feature)

## User stories

- As a <role>, I want <action>, so that <value>.

## Functional requirements

- **FR-1.** The system must ...
- **FR-2.** ...

## Acceptance criteria

- **AC-1** (FR-1). Given ..., when ..., then ...
- **AC-2** (FR-1). Given ..., when ..., then ...

## Non-functional requirements

- Security / performance / observability / contract compatibility.
- Runtime-affecting features must define deployment acceptance criteria once staging is available: compatible migrations/configuration, readiness, smoke verification and rollback expectations. Record staging prerequisites where it does not yet exist. See ADR-0008 for the delivery sequence.
- For HTTP services and the API gateway, include numbered FR/AC entries for OpenAPI and Swagger UI using the [roadmap API documentation requirements](../../ROADMAP.md#api-documentation-across-services). Cover actual routes, shared contract schemas, errors, security, configuration, automated document checks and a manual UI flow. Document event contracts separately from HTTP.

## Learning focus

Which backend concepts the owner should understand after this feature (Claude explains them in the report).

## Open questions

- [ ] ...
