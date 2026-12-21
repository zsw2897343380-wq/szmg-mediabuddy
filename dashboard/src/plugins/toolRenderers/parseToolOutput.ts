import type { DraftReceipt } from "../../api/modules/drafts";
import type { OctopUiHint, ParsedToolOutput } from "./types";

export function savedDraft(output: unknown): DraftReceipt | null {
  if (!output || typeof output !== "object") return null;
  const { status, body } = output as { status?: number; body?: DraftReceipt };
  return status === 201 &&
    body?.kind === "library_draft" &&
    typeof body.id === "string" &&
    typeof body.name === "string" &&
    (body.project_id === null || typeof body.project_id === "string")
    ? body
    : null;
}

function asOctopUi(value: unknown): OctopUiHint | undefined {
  if (!value || typeof value !== "object") return undefined;
  const obj = value as Record<string, unknown>;
  const renderer = typeof obj.renderer === "string" ? obj.renderer.trim() : "";
  if (!renderer) return undefined;
  const version =
    typeof obj.version === "number" && Number.isFinite(obj.version)
      ? obj.version
      : undefined;
  return version === undefined ? { renderer } : { renderer, version };
}

/**
 * Parse tool ``output`` for the ``octop_ui`` envelope.
 * Accepts a JSON string or an already-parsed object.
 */
export function parseOctopToolOutput(output: unknown): ParsedToolOutput {
  if (output === undefined || output === null || output === "") {
    return {
      isJson: false,
      raw: output,
      text: typeof output === "string" ? output : undefined,
    };
  }

  if (typeof output === "object") {
    if (Array.isArray(output)) {
      return { isJson: true, raw: output };
    }
    const obj = output as Record<string, unknown>;
    return {
      isJson: true,
      raw: output,
      octopUi: asOctopUi(obj.octop_ui),
      data: "data" in obj ? obj.data : undefined,
      text: typeof obj.text === "string" ? obj.text : undefined,
    };
  }

  if (typeof output !== "string") {
    return { isJson: false, raw: output, text: String(output) };
  }

  try {
    const raw = JSON.parse(output) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        isJson: true,
        raw,
        text: typeof raw === "string" ? raw : undefined,
      };
    }
    const obj = raw as Record<string, unknown>;
    const octopUi = asOctopUi(obj.octop_ui);
    const text = typeof obj.text === "string" ? obj.text : undefined;
    const data = "data" in obj ? obj.data : undefined;
    return { isJson: true, raw, octopUi, data, text };
  } catch {
    return { isJson: false, raw: output, text: output };
  }
}

/** Rebuild a JSON output string after L2 ``patchResult`` on ``data``. */
export function mergePatchedToolOutput(
  previousOutput: string | undefined,
  nextData: unknown,
): string {
  const parsed = parseOctopToolOutput(previousOutput);
  if (parsed.isJson && parsed.raw && typeof parsed.raw === "object") {
    const base = { ...(parsed.raw as Record<string, unknown>) };
    base.data = nextData;
    return JSON.stringify(base);
  }
  if (typeof nextData === "string") {
    return nextData;
  }
  try {
    return JSON.stringify(nextData);
  } catch {
    return String(nextData);
  }
}

/**
 * Resolve the effective UI payload for a tool result.
 *
 * Precedence: an explicit ``data`` key always wins (e.g. after an L2
 * ``patchResult`` rewrite); an offloaded envelope (``data_ref: "artifact"``)
 * falls back to the message ``artifact``; otherwise legacy shapes pass through
 * (``raw`` for JSON, ``output`` text otherwise).
 */
export function resolvePluginUiData(
  parsed: ParsedToolOutput,
  artifact: unknown,
  output: string | undefined,
): unknown {
  if (parsed.data !== undefined) return parsed.data;
  const raw = parsed.raw;
  if (
    parsed.octopUi &&
    raw !== null &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    (raw as Record<string, unknown>).data_ref === "artifact" &&
    artifact != null
  ) {
    return artifact;
  }
  return parsed.isJson ? parsed.raw : output;
}

export type ProposedChange = {
  id: string;
  name: string;
  project_id: string | null;
  line: number;
  before: string;
  after: string;
  base: string;
  shared?: boolean;
  kind: "revision_proposal";
};
export function proposedChange(output: unknown): ProposedChange | null {
  const r = output as { status: number; body: ProposedChange } | null;
  const p = r?.body;
  return r?.status === 200 &&
    p?.kind === "revision_proposal" &&
    [p.id, p.name, p.before, p.after, p.base].every(
      (x) => typeof x === "string",
    ) &&
    typeof p.line === "number" &&
    (p.project_id === null || typeof p.project_id === "string")
    ? p
    : null;
}

export function proposedPlan(output: unknown) {
  const data = output as {
    status: number;
    body?: { kind: string; project_id: string; change_id: string };
  } | null;
  const ref = data?.body;
  return data?.status === 200 &&
    ref?.kind === "plan_proposal" &&
    typeof ref.project_id === "string" &&
    typeof ref.change_id === "string" &&
    /^[a-zA-Z0-9_-]+$/.test(ref.project_id) &&
    /^[A-Z0-9]{26}$/.test(ref.change_id)
    ? { project_id: ref.project_id, change_id: ref.change_id }
    : null;
}
