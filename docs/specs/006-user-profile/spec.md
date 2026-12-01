---
id: "006"
slug: user-profile
title: User profile
status: draft
services: [auth-service, contracts]
created: 2026-11-30
---

# 006: User profile

## Context

Feature 001 provides account identity and authentication but stores no personal profile details. The owner requested a first name, surname and phone number. This extends the buyer account described in the [PRD](../../PRD.md). The proposed scope keeps profile ownership in auth-service; a separate user-service is not required for these fields.

The owner scheduled this after early CI, container packaging and staging (003–005), before Auth Swagger (007) and API gateway (008). Feature numbering was updated on 2026-12-01; the profile requirements remain draft.

## Goals

Allow authenticated users to read and edit their own first name, surname and phone number. Preserve existing accounts and authentication behavior.

## Non-goals

A separate user-service, public profile lookup, editing other users, changing email or password, avatars, addresses and frontend implementation. SMS verification and using a phone number for login are excluded from the proposed scope pending owner confirmation.

## User stories

- As a buyer, I can view and update my own contact details.
- As an existing buyer, I can continue signing in before completing my profile.

## Functional requirements

- **FR-1.** A user's profile contains `firstName`, `lastName` and `phoneNumber`. The requiredness and registration behavior must be resolved before approval.
- **FR-2.** An authenticated user can read and update only their own profile. Derive ownership from the verified access token; do not accept a caller-supplied user ID to select another profile.
- **FR-3.** Support partial updates: omitted fields retain their previous values. Define clearing behavior before approval. Reject unsupported fields, including account roles and identity fields.
- **FR-4.** Validate profile inputs with shared Zod contracts. Define name length limits, whitespace handling and phone format before approval. Phone numbers are strings and must preserve the international prefix. Do not assume that a stored number is verified or unique.
- **FR-5.** Preserve existing users, credentials and refresh sessions. Profile updates do not modify passwords, roles, email, tokens or JWT claims.
- **FR-6.** The proposed initial scope stores phone numbers without SMS verification and does not use them as login credentials, pending owner confirmation.

## Acceptance criteria

- **AC-1 (FR-1, FR-2).** An authenticated user updates all three fields with valid values; a subsequent profile read returns the persisted values.
- **AC-2 (FR-2).** Profile reads and writes without a valid access token return 401. With two accounts, updating the first user's profile leaves the second user's profile unchanged; attempts to select another user through request data are rejected.
- **AC-3 (FR-3).** Updating only one field preserves the other two. Attempts to update role, email, password or user identity return 400 without changing the profile or account.
- **AC-4 (FR-4).** Invalid field types, overlong names and invalid phone formats return 400 and leave stored values unchanged. Exact boundary cases depend on the approved validation rules.
- **AC-5 (FR-5).** Migrations preserve existing accounts and sessions. An existing account can still log in, refresh its session and read its profile before supplying personal details; representation of missing values must be defined before approval.
- **AC-6 (FR-5).** A successful profile update leaves the user's role, email and password unchanged, and an existing refresh session remains usable.
- **AC-7 (FR-6).** Under the proposed storage-only scope, saving a phone number requires no SMS provider, does not mark it verified and does not enable phone-based login.

## Non-functional requirements

Use a backward-compatible database migration and preserve existing API contracts. Keep profile data out of JWTs and application logs. Each service continues to access only its own database. Cover every acceptance criterion with automated tests in the subsequent approved plan.

## Learning focus

Explain account identity versus profile data, authorization based on token identity, partial-update semantics and backward-compatible changes to populated tables.

## Open questions

- [ ] Are these fields optional and completed after registration, or required during registration? If required, define treatment of existing accounts.
- [ ] Confirm storage-only phone support or include SMS verification with a separately defined scope.
- [ ] Approve name validation limits and normalization, phone format, missing-value representation and field-clearing semantics.
