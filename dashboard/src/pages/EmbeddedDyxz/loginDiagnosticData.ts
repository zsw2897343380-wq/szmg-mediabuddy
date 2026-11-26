import { parseApiError } from "../../utils/apiError";

export type LoginDiagnosticFields = Record<string, string | number | boolean>;
export type LoginDiagnosticReporter = (
  stage: string,
  fields?: LoginDiagnosticFields,
) => void;
export type LoginDiagnosticEntry = {
  elapsed: number;
  stage: string;
  fields: LoginDiagnosticFields;
};

const reasons = new Set([
  "profile_unauthorized",
  "profile_rejected",
  "profile_missing",
  "member_id_missing",
  "member_id_mismatch",
  "mobile_missing",
  "mobile_invalid",
  "profile_invalid_json",
  "profile_timeout",
  "profile_http_error",
  "profile_transport_error",
  "not_configured",
]);
const stages = new Set(["member_profile", "mobile_decode", "configuration"]);
const codes = new Set([
  "DYXZ_INVALID_CREDENTIALS",
  "DYXZ_UNAVAILABLE",
  "DYXZ_NOT_CONFIGURED",
  "AUTH_FAILED",
  "TOKEN_EXPIRED",
  "FORBIDDEN",
]);

/** Never include raw exception messages or arbitrary backend fields in the panel. */
export function safeLoginFailure(error: unknown): LoginDiagnosticFields {
  const parsed = parseApiError(error);
  const fields: LoginDiagnosticFields = {
    code: parsed?.code && codes.has(parsed.code) ? parsed.code : "other_error",
  };
  const details = parsed?.details;
  if (
    typeof details?.diagnostic_reason === "string" &&
    reasons.has(details.diagnostic_reason)
  )
    fields.reason = details.diagnostic_reason;
  if (
    typeof details?.diagnostic_stage === "string" &&
    stages.has(details.diagnostic_stage)
  )
    fields.stage = details.diagnostic_stage;
  if (
    typeof details?.upstream_status === "number" &&
    Number.isInteger(details.upstream_status) &&
    details.upstream_status >= 100 &&
    details.upstream_status <= 599
  )
    fields.upstream_status = details.upstream_status;
  return fields;
}

function valueType(value: unknown): string {
  return value === null
    ? "null"
    : Array.isArray(value)
    ? "array"
    : typeof value;
}

function nonempty(value: unknown): boolean {
  return typeof value === "string"
    ? value.trim().length > 0
    : typeof value === "number" && Number.isFinite(value);
}

/** Field presence/types only; even malformed credential values stay private. */
export function nativeCredentialFields(value: unknown): LoginDiagnosticFields {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return { result_type: "invalid_json" };
    }
  }
  const fields: LoginDiagnosticFields = { result_type: valueType(parsed) };
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return fields;
  const data = parsed as Record<string, unknown>;
  const info = data.UserInfo;
  fields.UserInfo_type = valueType(info);
  for (const name of ["Token", "token"]) {
    fields[`${name}_present`] = Object.prototype.hasOwnProperty.call(
      data,
      name,
    );
    fields[`${name}_type`] = valueType(data[name]);
    fields[`${name}_nonempty`] = nonempty(data[name]);
  }
  if (info && typeof info === "object" && !Array.isArray(info)) {
    const record = info as Record<string, unknown>;
    for (const name of ["MemberUid", "Eszid", "MemberToken"]) {
      fields[`${name}_present`] = Object.prototype.hasOwnProperty.call(
        record,
        name,
      );
      fields[`${name}_type`] = valueType(record[name]);
      fields[`${name}_nonempty`] = nonempty(record[name]);
    }
  }
  return fields;
}
