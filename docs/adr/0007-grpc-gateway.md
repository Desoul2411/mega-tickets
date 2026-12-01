# ADR-0007: REST at the public gateway and gRPC for synchronous backend calls

- Status: accepted
- Date: 2026-12-01

## Context

The web client needs a stable JSON API and interactive HTTP documentation. The gateway needs a typed request/response contract with each backend it calls. Auth already serves HTTP clients, while booking coordination needs durable messages that survive unavailable subscribers.

## Decision

The browser calls the gateway's REST/JSON endpoints under `/api/*`. Introduce the first synchronous gRPC client and server with the gateway-to-Auth integration. Add gateway RPCs to Catalog, Booking and Payment when their public operations are delivered. This decision covers those gateway calls only. The booking saga and domain events use RabbitMQ with the transactional outbox. BullMQ/Redis runs service-local jobs. [Messaging decision](0003-bullmq-and-rabbitmq.md)

Keep versioned protobuf service and message definitions in `packages/contracts`. Preserve field numbers across releases and reserve removed numbers and names. Proto definitions describe wire compatibility. Zod validates business inputs at each service boundary. Generated TypeScript types aid callers at compile time. The implementing spec selects tooling, checks exact compatible dependencies, and verifies that encoded messages, field presence and business validation agree.

The gateway documents the actual public HTTP API in OpenAPI and Swagger UI. Internal RPC consumers use the service's proto definitions. Auth retains its implemented HTTP routes and planned service-local Swagger alongside the RPC adapter. Both adapters should call the same application logic. Retiring any existing HTTP route requires a separate approved migration for consumers. Health endpoints and metrics exposition remain HTTP where implemented.

## Runtime boundaries

- Derive outgoing metadata from gateway-controlled values. Forward the access JWT on protected RPCs. The receiving service extracts it from RPC metadata, verifies it locally and enforces roles and resource ownership. Discard caller-supplied identity or role headers. Send refresh credentials only to Auth. Use private service networking and TLS for production RPC connections. [Authentication decision](0002-auth-refresh-token-rotation.md)
- Give each RPC a deadline within the caller's remaining budget and propagate cancellation to downstream work where supported. Bound retries by attempts and the remaining deadline. Retry only reads or writes whose idempotency is enforced. A lost response can follow a committed write. Refresh rotation and registration receive no automatic write retry.
- Translate gRPC status and allowlisted domain errors into the documented HTTP response. For example, invalid input maps to 400, missing or invalid credentials to 401, denied access to 403, duplicate registration to 409, unavailable service to 503 and deadline exceeded to 504. Preserve the established public error envelope. Return sanitized server errors for unexpected failures. Exclude raw RPC details, database errors, metadata and credentials from responses and logs.
- Propagate trace context through RPC metadata. Instrument client/server request rate, errors and duration by service, method and status during the observability stage. Avoid identifiers and payload values as metric labels.

## Consequences

The gateway owns HTTP-to-RPC mapping, and transport compatibility needs tests on both sides. HTTP throughout would reuse existing tooling, while gRPC gives internal callers a versioned binary contract. Introduce the additional protocol on the first real gateway integration and expand it only with concrete synchronous operations.
