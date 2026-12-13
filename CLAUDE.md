# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm run dev` — Next.js dev server (http://localhost:3000). Setup: `cp .env.example .env.local` and keep `STORE=file`, `DRY_RUN=true`, set `ADMIN_PASSWORD`.
- `npm run build` / `npm start` — production build / serve.
- `npm run build:lambda` — esbuild-bundles `lambda/index.js` + `lib/` into `dist/lambda.zip`.
- `npm run deploy:lambda` — build, then `aws lambda update-function-code` (AWS profile `saabir-postpilot`, region `ap-south-1`, function `postpilot-publisher`).
- No test or lint tooling is configured.

`AGENTS.md` warns this Next.js version (16.x) has breaking changes: read the relevant guide in `node_modules/next/dist/docs/` before writing Next code. Note that the middleware file is `proxy.js` (exporting `proxy`), not `middleware.js`.

## Architecture

PostPilot schedules posts to Instagram, Facebook, TikTok and YouTube. Plain JavaScript (ESM, no TypeScript), `@/*` aliases the repo root.

**Two runtimes share `lib/`.** The Next.js app (Vercel) handles UI + API; an AWS Lambda (`lambda/index.js`) does the actual publishing. `lib/publisher.js` (`publishTarget`, `sweep`) and `lib/store*.js` are used by both, so anything in `lib/` that the Lambda reaches must stay bundle-able and must not depend on Next. Lambda gets OAuth secrets from SSM (`loadSecrets` in `lib/env.js`) rather than env vars.

**Data model:** a *post* (caption, media, `scheduledAt`) has one *target* per selected *account*. Targets carry the state machine (`scheduled` → `published` / `failed`), `attempts`, `runAt`, `scheduleName`. Publishing claims a target atomically (`claimTarget`) so duplicate triggers are skipped; failures retry up to 3 times with exponential backoff, and claims older than 20 min are treated as crashed and released.

**Scheduling:** `lib/scheduling.js` creates one one-time EventBridge Scheduler schedule per target pointing at the Lambda (imminent posts <60s are invoked directly). An hourly `{sweep:true}` event is the safety net for anything overdue.

**Local mode (`STORE=file`)** swaps everything AWS out: `lib/store.js` selects `store-file.js` (JSON in `./data/store.json`) vs `store-dynamo.js`; `LOCAL` in `lib/env.js` disables scheduler calls; `instrumentation.js` polls `sweep()` every 15s. `DRY_RUN` (default true unless `"false"`) makes `publishTo` log instead of posting. In production, DRY_RUN is also read by the Lambda from its own stack config, so flip it in both Vercel and the CloudFormation stack.

**Providers** (`lib/providers/{facebook,instagram,tiktok,youtube}.js`) each export `validate(post)` and `publish(post, account)`; register new ones in `providers/index.js` and add an OAuth connector in `lib/oauth.js` (connectors: `meta`, `instagram`, `google`, `tiktok`, routed via `app/auth/[id]/{start,callback}`).

**Auth/UI:** single-owner app. `proxy.js` requires a signed session cookie (`lib/session.js`) for everything except login, `/media/`, and static assets. The UI is two static pages (`public/app.html`, `public/login.html`) served via rewrites in `next.config.mjs`; API routes are under `app/api/`, business logic in `lib/service.js`.

**Infra:** `infra/template.yaml` (CloudFormation) defines the S3 bucket, 3 DynamoDB tables, Lambda, scheduler group/role, Vercel IAM user and budget alert; see `infra/README.md` for deploy and SSM secret setup. Vercel AWS creds use `APP_`-prefixed env vars (`APP_AWS_ACCESS_KEY_ID`, etc.) to avoid reserved names.

`legacy-express/` is the original local-only version, kept for reference — don't edit it.
