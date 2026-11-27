---
id: "002"
slug: auth-background-jobs
title: Auth background jobs
status: planned
services: [auth-service]
created: 2026-11-27
---

# 002: Auth background jobs

## Context

The [PRD](../../PRD.md) calls for a welcome email after signup. [Feature 001](../001-auth/spec.md) creates accounts and stores refresh-token families in the auth database. Each family retains used token digests for reuse detection under [ADR-0002](../../adr/0002-auth-refresh-token-rotation.md). [ADR-0003](../../adr/0003-bullmq-and-rabbitmq.md) assigns internal background work to BullMQ and Redis.

## Goals

- Send a welcome email independently of the registration response.
- Remove expired refresh-token families while preserving refresh rotation and reuse detection.
- Make both jobs runnable and verifiable in the local environment.

## Non-goals

- Feature 011 owns the separate notification service and RabbitMQ event publication.
- Email verification, password reset, and ticket emails belong to separate user flows.
- This feature uses a local SMTP inbox for development. Production mail provider setup is separate.

## User stories

- As a buyer, I can start using my account as soon as registration succeeds and receive a welcome email afterward.
- As a developer, I can see local mail delivery and investigate exhausted retries.
- As an operator, I can remove obsolete token data while buyers continue to use and revoke their sessions.

## Functional requirements

- **FR-1.** Committing an account also records one pending welcome email for that account in PostgreSQL. An unsuccessful registration or a later login schedules none. A temporary Redis or SMTP outage must allow registration to return its normal response. If Redis is unavailable when the account is created, the pending email survives a service restart and becomes eligible for delivery when Redis recovers.
- **FR-2.** The welcome email job uses the account ID to look up the recipient and has a stable identity per account. A transient SMTP failure is retried with exponential backoff for up to five total attempts. A job that exhausts its attempts remains inspectable. Repeated scheduling after a confirmed send must avoid another delivery. An ambiguous SMTP outcome, such as a worker interruption immediately after acceptance, may lead to a duplicate email.
- **FR-3.** Schedule refresh-token cleanup once per day in UTC by default. Allow a configurable schedule for local testing and maintain one effective schedule across replicas and restarts. Each run removes a family and its tokens only when every token in that family has reached its expiry time. This rule also applies to revoked families.
- **FR-4.** Retain the full token history of any family with an unexpired token. In particular, an expired, used ancestor must still trigger reuse detection when its successor is active. Cleanup must be safe to repeat and safe alongside refresh and logout. Cleanup never deletes user accounts.

## Acceptance criteria

- **AC-1 (FR-1, FR-2).** A valid registration returns 201 and a token pair while the email worker is paused. After the worker resumes, the local SMTP inbox receives one welcome email addressed to the account. Duplicate registration and later login create no additional welcome jobs or messages.
- **AC-2 (FR-1).** Register while Redis is unavailable and observe 201. Restart the service before restoring Redis. Once Redis recovers, the registered account receives its pending welcome email without another signup.
- **AC-3 (FR-2).** A controlled transient SMTP failure is followed by a successful retry. A separate job with persistent SMTP failures reaches five attempts and remains visible as failed. Duplicate scheduling for the same account, before processing and after confirmed delivery, results in one accepted message.
- **AC-4 (FR-3).** Verify that the default schedule runs once per day in UTC. Set a shorter schedule for the test, initialize it from two service instances, and restart one of them. Observe a single effective cleanup schedule. A scheduled run removes fully expired families and their token rows in both the revoked and unrevoked cases. It leaves user accounts and unexpired independent sessions in place.
- **AC-5 (FR-4).** After a run, a family with an expired, used ancestor and an unexpired successor still has both token rows. Replaying the ancestor returns 401 and revokes the successor. An independent session can still refresh successfully.
- **AC-6 (FR-3, FR-4).** Run cleanup repeatedly with a fully expired family and two unexpired sessions. Refresh one unexpired session and log out the other concurrently with cleanup. The expired family is removed with its token rows, the refresh succeeds, and logout revokes only its own family.

## Non-functional requirements

- Use the auth service's own PostgreSQL database, BullMQ backed by Redis, and a local Mailpit inbox. Verify the interactions with real PostgreSQL and Redis and a controlled SMTP endpoint. Local setup requires no external mail credentials.
- Keep the existing registration and session HTTP contracts. Process cleanup in bounded batches so a backlog does not require an unbounded database transaction.
- Use account IDs in queue payloads. Keep email addresses, passwords, raw tokens, token digests, and SMTP credentials out of logs and job payloads.
