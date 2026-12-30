import {
  RUNTIME_CONFIG_ENVIRONMENTS,
  RUNTIME_CONFIG_KINDS,
  RuntimeConfigUpdateSchema,
  validateNameList,
  type RuntimeConfigEnvironment,
  type RuntimeConfigKind,
  type RuntimeConfigSetting,
  type RuntimeConfigState,
  type RuntimeConfigUpdate,
  type RuntimeConfigValue,
} from "../../../../packages/schema/src/admin-runtime-config";
import {
  fail,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import { json } from "./cloud-backup-http";
import {
  DEFAULT_FEATURE_FLAGS,
  type FeatureFlagName,
  type KVNamespaceLike,
} from "./feature-flags";
import {
  RUNTIME_VARIABLES,
  allowedOverrides,
  isAllowedValue,
} from "./runtime-variables";

/**
 * Operator view of runtime flags and variables:
 *
 *   GET /api/admin/config
 *   PUT /api/admin/config/{env}/{kind}/{name}
 *
 * The router has already checked the admin token.
 */

const MAX_BODY_BYTES = 16_384;
const KV_PREFIX: Record<RuntimeConfigKind, string> = {
  flags: "flags",
  variables: "vars",
};

const FLAG_DESCRIPTIONS: Record<FeatureFlagName, string> = {
  adventureArtwork: "Shows matched artwork while playing an adventure.",
  artworkDemandTelemetry:
    "Counts which artwork adventures looked for, without names or story text.",
  artworkCueInspector:
    "Shows a local cue and artwork-signal inspector under public generator results.",
  npcAncestryConflicts:
    "Checks portrait identities for conflicts with the character's ancestry.",
  chatBridge:
    "Shows the trial panel in Settings, AI, for sharing a vault with ChatGPT. The relay only accepts the staging site.",
  chatBridgeMultiVault:
    "Enables multi-vault per-connection grants and management UI for the ChatGPT MCP bridge.",
};

const SETTINGS: Record<
  RuntimeConfigKind,
  Record<string, RuntimeConfigSetting>
> = {
  flags: Object.fromEntries(
    Object.entries(DEFAULT_FEATURE_FLAGS).map(([name, value]) => [
      name,
      {
        kind: "flags",
        name,
        type: "boolean",
        default: value,
        description: FLAG_DESCRIPTIONS[name as FeatureFlagName],
      },
    ]),
  ),
  variables: Object.fromEntries(
    Object.entries(RUNTIME_VARIABLES).map(([name, rule]) => [
      name,
      { kind: "variables", name, ...rule } as unknown as RuntimeConfigSetting,
    ]),
  ),
};

type WritableKV = KVNamespaceLike &
  Required<Pick<KVNamespaceLike, "getWithMetadata" | "put">>;

function writableKV(env: AdminArtworkEnv): WritableKV | null {
  const kv = env.FEATURE_FLAGS;
  return kv?.getWithMetadata && kv.put ? (kv as WritableKV) : null;
}

function unavailable(request: Request, env: AdminArtworkEnv): Response {
  return fail(
    request,
    "The settings store is unavailable. Nothing was changed.",
    503,
    env,
    "CONFIG_UNAVAILABLE",
  );
}

function parseStored(raw: string | null): unknown {
  try {
    return raw === null ? {} : JSON.parse(raw);
  } catch {
    // Readers already ignore malformed JSON, so the page shows defaults too.
    return {};
  }
}

/** Throws when KV cannot be read, so an outage never looks like "all default". */
async function readState(
  kv: WritableKV,
  env: RuntimeConfigEnvironment,
  kind: RuntimeConfigKind,
): Promise<RuntimeConfigState> {
  const { value, metadata } = await kv.getWithMetadata(
    `${KV_PREFIX[kind]}:${env}`,
  );
  const stamp = (metadata as { updatedAt?: unknown } | null)?.updatedAt;
  return {
    overrides: allowedOverrides(SETTINGS[kind], parseStored(value)),
    updatedAt: typeof stamp === "string" ? stamp : null,
  };
}

/** GET /api/admin/config */
export async function handleAdminRuntimeConfigRead(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const kv = writableKV(env);
  if (!kv) return unavailable(request, env);
  const readEnvironment = async (name: RuntimeConfigEnvironment) => {
    const [flags, variables] = await Promise.all([
      readState(kv, name, "flags"),
      readState(kv, name, "variables"),
    ]);
    return { flags, variables };
  };
  try {
    const [staging, prod] = await Promise.all([
      readEnvironment("staging"),
      readEnvironment("prod"),
    ]);
    return json(request, {
      settings: RUNTIME_CONFIG_KINDS.flatMap((kind) =>
        Object.values(SETTINGS[kind]),
      ),
      environments: { staging, prod },
    });
  } catch {
    return unavailable(request, env);
  }
}

function findSetting(
  envName: string,
  kind: string,
  name: string,
): {
  envName: RuntimeConfigEnvironment;
  kind: RuntimeConfigKind;
  setting: RuntimeConfigSetting;
} | null {
  const environment = RUNTIME_CONFIG_ENVIRONMENTS.find((e) => e === envName);
  const knownKind = RUNTIME_CONFIG_KINDS.find((k) => k === kind);
  if (!environment || !knownKind || !Object.hasOwn(SETTINGS[knownKind], name)) {
    return null;
  }
  return {
    envName: environment,
    kind: knownKind,
    setting: SETTINGS[knownKind][name],
  };
}

type ParsedUpdateResult =
  | { ok: true; data: RuntimeConfigUpdate }
  | {
      ok: false;
      status: 400 | 413;
      code: "INVALID_VALUE" | "REQUEST_TOO_LARGE";
      message: string;
    };

function invalidValue(
  message = "That value is not allowed for this setting.",
): ParsedUpdateResult {
  return { ok: false, status: 400, code: "INVALID_VALUE", message };
}

function nameListValidationError(
  setting: RuntimeConfigSetting,
  rawValue: unknown,
): string | null {
  if (
    setting.type !== "nameList" ||
    rawValue === null ||
    rawValue === undefined
  ) {
    return null;
  }
  const checked = validateNameList(rawValue);
  return checked.ok ? null : checked.message;
}

function extractRawUpdateValue(raw: unknown): unknown {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as { value?: unknown }).value
    : undefined;
}

async function parseUpdate(
  request: Request,
  setting: RuntimeConfigSetting,
): Promise<ParsedUpdateResult> {
  const body = await readJson(request, MAX_BODY_BYTES);
  if ("error" in body) {
    return body.error === "too-large"
      ? {
          ok: false,
          status: 413,
          code: "REQUEST_TOO_LARGE",
          message: `Request body is too large (limit ${MAX_BODY_BYTES} bytes).`,
        }
      : invalidValue();
  }
  const parsed = RuntimeConfigUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const message = nameListValidationError(
      setting,
      extractRawUpdateValue(body.value),
    );
    return invalidValue(message ?? undefined);
  }
  const { value } = parsed.data;
  if (value === null) return { ok: true, data: parsed.data };
  const message = nameListValidationError(setting, value);
  if (message) return invalidValue(message);
  return isAllowedValue(setting, value)
    ? { ok: true, data: parsed.data }
    : invalidValue();
}

/** A newer stamp in KV means someone else saved since the page was loaded. */
function isStale(stored: string | null, sent: string | null): boolean {
  return stored !== null && (sent === null || stored > sent);
}

function applyChange(
  setting: RuntimeConfigSetting,
  current: Record<string, RuntimeConfigValue>,
  value: RuntimeConfigValue | null,
): Record<string, RuntimeConfigValue> {
  const { [setting.name]: _previous, ...rest } = current;
  if (
    value === null ||
    (setting.type === "nameList" && Array.isArray(value) && value.length === 0)
  ) {
    return rest;
  }
  return { ...rest, [setting.name]: value };
}

function formatAuditValue(value: RuntimeConfigValue): string {
  if (Array.isArray(value)) {
    return value.length === 0 ? "none" : value.join(", ");
  }
  return String(value);
}

/** PUT /api/admin/config/{env}/{kind}/{name} */
export async function handleAdminRuntimeConfigUpdate(
  request: Request,
  env: AdminArtworkEnv,
  target: { envName: string; kind: string; name: string },
  now: () => Date = () => new Date(),
): Promise<Response> {
  const found = findSetting(target.envName, target.kind, target.name);
  if (!found) return fail(request, "Not found", 404, env);
  const { envName, kind, setting } = found;
  const parsedUpdate = await parseUpdate(request, setting);
  if (!parsedUpdate.ok) {
    return fail(
      request,
      parsedUpdate.message,
      parsedUpdate.status,
      env,
      parsedUpdate.code,
    );
  }
  const update = parsedUpdate.data;
  const kv = writableKV(env);
  if (!kv) return unavailable(request, env);

  const current = allowedOverrides(SETTINGS[kind], update.overrides);
  const overrides = applyChange(setting, current, update.value);
  const updatedAt = now().toISOString();
  try {
    const stored = await readState(kv, envName, kind);
    if (isStale(stored.updatedAt, update.updatedAt)) {
      return fail(
        request,
        "These settings changed since you loaded them. Reload and try again.",
        409,
        env,
        "CONFIG_CHANGED",
      );
    }
    await kv.put(`${KV_PREFIX[kind]}:${envName}`, JSON.stringify(overrides), {
      metadata: { updatedAt },
    });
  } catch {
    return unavailable(request, env);
  }

  const audited = await appendAuditEntry(env, {
    action: kind === "flags" ? "config.flag" : "config.variable",
    target: { kind: "config", id: `${envName}/${setting.name}` },
    change: {
      from: formatAuditValue(current[setting.name] ?? setting.default),
      to: formatAuditValue(overrides[setting.name] ?? setting.default),
    },
  });
  return withAudit(request, { overrides, updatedAt }, audited, env);
}
