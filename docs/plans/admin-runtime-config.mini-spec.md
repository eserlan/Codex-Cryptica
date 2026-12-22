# Runtime flags and variables in the admin console

## What

An operator can see and change runtime feature flags and typed variables, for staging and production, without the command line or a deploy.

- Changes save straight away in both environments, with no confirmation step (owner decision, 2026-12-22).
- Every change is recorded in the audit log with its old and new value.
- Variables are a fixed list in code, each with a type, default and allowed range. A new one needs a deploy.
- First variables: `artworkImageModel`, `feedbackHourlyLimit`, `feedbackDailyLimit`.

## Slices

1. **Worker API** (this file, `admin-runtime-config.ts`, `runtime-variables.ts`, shared schema, audit log labels).
2. **Flags tab** in `/admin/vaults`.

## How

- **Storage:** the existing `FEATURE_FLAGS` KV namespace. Flags stay under `flags:{env}`; variables use `vars:{env}`. Only overrides are stored, so a setting with none follows its code default.
- **API:** `GET /api/admin/config` returns the settings list and both environments. `PUT /api/admin/config/{env}/{flags|variables}/{name}` takes `{ value, overrides, updatedAt }`; `value: null` returns the setting to its default.
- **Why the caller sends the current overrides:** KV reads can lag a write by up to a minute. Merging into a lagging read would undo the previous change.
- **Conflicts:** each write stores its time in KV metadata. A save from a page older than the stored time gets 409. This is best effort: KV has no atomic compare-and-set, so two saves within the lag can still overwrite each other. Values written with `wrangler` carry no time and are not detected.
- **Failure:** readers fall back to defaults if KV is unavailable or a value is not allowed. The admin API returns 503 instead, so an outage never looks like "everything is default".
- **Privacy:** variables are read by the worker only and are not in the public `/api/flags` response. Do not put secrets in them.
- **Environment:** one worker serves both. It picks staging or production from the request's origin, which a non-browser client can set, so every range must be safe in both.

## Adding a setting

- Flag: add it to `DEFAULT_FEATURE_FLAGS` in the worker (and in the web store if the app reads it) and describe it in `FLAG_DESCRIPTIONS`.
- Variable: add it to `RUNTIME_VARIABLES`, `RuntimeVariables` and `DEFAULTS`, then read it with `readRuntimeVariables`.
