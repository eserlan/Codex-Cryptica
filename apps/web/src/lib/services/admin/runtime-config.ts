import type {
  RuntimeConfigEnvironment,
  RuntimeConfigResponse,
  RuntimeConfigSetting,
  RuntimeConfigState,
  RuntimeConfigUpdateResponse,
  RuntimeConfigValue,
} from "schema";
import { AdminConsoleService } from "./admin-console";

/** Client for runtime flags and variables (docs/plans/admin-runtime-config.mini-spec.md). */
export class RuntimeConfigService extends AdminConsoleService {
  load(token: string, signal?: AbortSignal): Promise<RuntimeConfigResponse> {
    return this.call<RuntimeConfigResponse>("/api/admin/config", token, {
      signal,
    });
  }

  /**
   * `value: null` returns the setting to its default. `state` is what the page
   * currently shows: the worker's own copy can lag the last save.
   */
  save(
    token: string,
    env: RuntimeConfigEnvironment,
    setting: RuntimeConfigSetting,
    state: RuntimeConfigState,
    value: RuntimeConfigValue | null,
  ): Promise<RuntimeConfigUpdateResponse> {
    return this.call<RuntimeConfigUpdateResponse>(
      `/api/admin/config/${env}/${setting.kind}/${encodeURIComponent(setting.name)}`,
      token,
      {
        method: "PUT",
        body: {
          value,
          overrides: state.overrides,
          updatedAt: state.updatedAt,
        },
      },
    );
  }
}
