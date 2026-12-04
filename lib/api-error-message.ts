export type ApiErrorConflict = {
  order_id?: number;
  table_id?: number | null;
  customer_name?: string | null;
  scheduled_at?: string | null;
  end_at?: string | null;
  status?: string | null;
};

export type ApiErrorDetailInfo = {
  status?: number;
  code?: string;
  message?: string;
  conflicts: ApiErrorConflict[];
  blocks: Array<Record<string, unknown>>;
};

/**
 * Normalise an axios error into the fields the app needs.
 *
 * Some endpoints still raise FastAPI's default `{ detail: ... }`, but the
 * backend's global HTTPException handler reshapes errors into
 * `{ status, message, errors: [detail] }`. Both shapes must be understood,
 * otherwise business codes such as RESERVATION_CONFLICT are silently missed.
 */
export function getApiErrorDetail(error: unknown): ApiErrorDetailInfo {
  const response = (error as { response?: { status?: number; data?: unknown } })
    ?.response;
  const status = response?.status;
  const data = response?.data;
  if (!data || typeof data !== "object") {
    return { status, conflicts: [], blocks: [] };
  }

  const payload = data as {
    message?: unknown;
    detail?: unknown;
    errors?: unknown;
  };
  const detail = payload.detail;
  const firstError = Array.isArray(payload.errors) ? payload.errors[0] : undefined;
  const meta =
    detail && typeof detail === "object"
      ? (detail as Record<string, unknown>)
      : firstError && typeof firstError === "object"
        ? (firstError as Record<string, unknown>)
        : undefined;

  const detailMessage =
    typeof detail === "string" ? detail.trim() : "";
  const metaMessage =
    typeof meta?.message === "string" ? meta.message.trim() : "";
  const envelopeMessage =
    typeof payload.message === "string" ? payload.message.trim() : "";

  return {
    status,
    code: typeof meta?.code === "string" ? meta.code : undefined,
    message: detailMessage || metaMessage || envelopeMessage || undefined,
    conflicts: Array.isArray(meta?.conflicts)
      ? (meta.conflicts as ApiErrorConflict[])
      : [],
    blocks: Array.isArray(meta?.blocks)
      ? (meta.blocks as Array<Record<string, unknown>>)
      : [],
  };
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const response = (error as { response?: { data?: unknown } })?.response?.data;
  if (!response || typeof response !== "object") return fallback;
  const data = response as { message?: unknown; detail?: unknown };
  if (typeof data.detail === "string" && data.detail.trim()) return data.detail;
  if (data.detail && typeof data.detail === "object") {
    const detail = data.detail as {
      message?: unknown;
      blockers?: unknown;
      errors?: unknown;
    };
    const message = typeof detail.message === "string" ? detail.message.trim() : "";
    const blockers = Array.isArray(detail.blockers)
      ? detail.blockers.map(String).map((item) => item.trim()).filter(Boolean)
      : [];
    if (message && blockers.length) return `${message}\n${blockers.map((item) => `• ${item}`).join("\n")}`;
    if (message) return message;
    if (detail.errors && typeof detail.errors === "object") {
      const errors = Object.entries(detail.errors as Record<string, unknown>)
        .map(([channel, reason]) => {
          const text = typeof reason === "string" ? reason.trim() : "";
          return text ? `${channel.toUpperCase()}: ${text}` : "";
        })
        .filter(Boolean);
      if (errors.length) return errors.join("; ");
    }
  }
  if (typeof data.message === "string" && data.message.trim()) return data.message;
  return fallback;
}
