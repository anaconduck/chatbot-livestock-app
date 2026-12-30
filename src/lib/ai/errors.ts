import type { ChatErrorCode } from "@/types";

export const FRIENDLY_ERROR_MESSAGES: Record<ChatErrorCode, string> = {
  SUPABASE_ERROR:
    "Maaf, sistem sedang mengalami kendala koneksi ke basis data saat memproses pertanyaanmu. Silakan coba beberapa saat lagi.",
  LLM_RATE_LIMIT:
    "Maaf, asisten AI sedang melayani banyak permintaan dalam waktu bersamaan. Silakan tunggu sebentar lalu tekan tombol Coba Lagi.",
  LLM_TIMEOUT:
    "Maaf, waktu pemrosesan jawaban habis atau koneksi jaringan sedang lambat. Silakan tekan tombol Coba Lagi beberapa saat lagi.",
  LLM_AUTH_ERROR:
    "Maaf, layanan asisten AI sedang dalam pemeliharaan konfigurasi server. Silakan coba kembali beberapa saat lagi.",
  VALIDATION_ERROR:
    "Pertanyaan tidak valid. Pastikan pertanyaan diisi dengan benar dan tidak melebihi batas karakter.",
  UNKNOWN_ERROR:
    "Maaf, sistem sedang mengalami kendala koneksi saat memproses pertanyaanmu. Silakan coba beberapa saat lagi.",
};

export interface ChatServiceErrorOptions {
  code: ChatErrorCode;
  internalMessage: string;
  publicMessage?: string;
  httpStatus?: number;
  retryable?: boolean;
  isDatabasePausedLikely?: boolean;
  cause?: unknown;
}

export class ChatServiceError extends Error {
  public readonly code: ChatErrorCode;
  public readonly publicMessage: string;
  public readonly httpStatus: number;
  public readonly retryable: boolean;
  public readonly isDatabasePausedLikely: boolean;

  constructor(options: ChatServiceErrorOptions) {
    super(options.internalMessage);
    this.name = "ChatServiceError";
    this.code = options.code;
    this.publicMessage =
      options.publicMessage || FRIENDLY_ERROR_MESSAGES[options.code];
    this.httpStatus = options.httpStatus ?? defaultStatusForCode(options.code);
    this.retryable = options.retryable ?? options.code !== "VALIDATION_ERROR";
    this.isDatabasePausedLikely = Boolean(options.isDatabasePausedLikely);
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

function defaultStatusForCode(code: ChatErrorCode): number {
  switch (code) {
    case "VALIDATION_ERROR":
      return 400;
    case "LLM_RATE_LIMIT":
      return 429;
    case "LLM_TIMEOUT":
      return 504;
    case "SUPABASE_ERROR":
    case "LLM_AUTH_ERROR":
    case "UNKNOWN_ERROR":
    default:
      // Gunakan 503 Service Unavailable (bukan raw 500) agar semantik dan aman bagi klien
      return 503;
  }
}

function extractRawErrorText(err: unknown): string {
  if (!err) return "Unknown error";
  if (err instanceof AggregateError && Array.isArray(err.errors)) {
    return err.errors
      .map((item) => extractRawErrorText(item))
      .filter(Boolean)
      .join(" | ");
  }
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  if (typeof err === "object") {
    const maybeObj = err as Record<string, unknown>;
    const parts = [
      maybeObj.code,
      maybeObj.status,
      maybeObj.message,
      maybeObj.details,
      maybeObj.hint,
    ]
      .filter((v) => typeof v === "string" || typeof v === "number")
      .map(String);
    if (parts.length > 0) return parts.join(" - ");
  }
  return String(err);
}

export function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (err instanceof Error) {
    const msg = `${err.name} ${err.message}`.toLowerCase();
    return (
      err.name === "AbortError" ||
      err.name === "TimeoutError" ||
      msg.includes("aborted") ||
      msg.includes("timed out") ||
      msg.includes("timeout") ||
      msg.includes("etimedout")
    );
  }
  return false;
}

export function detectDatabasePausedIndication(rawMessage: string): boolean {
  const lower = rawMessage.toLowerCase();
  return (
    lower.includes("paused") ||
    lower.includes("project is inactive") ||
    lower.includes("540") ||
    lower.includes("521") ||
    lower.includes("tenant or user not found") ||
    lower.includes("enotfound") ||
    lower.includes("connection refused") ||
    lower.includes("econnrefused")
  );
}

export function classifySupabaseError(
  err: unknown,
  stage: string
): ChatServiceError {
  if (err instanceof ChatServiceError) return err;

  const rawText = extractRawErrorText(err);
  const pausedLikely = detectDatabasePausedIndication(rawText);
  const timedOut = isAbortOrTimeoutError(err);

  return new ChatServiceError({
    code: "SUPABASE_ERROR",
    httpStatus: 503,
    retryable: true,
    isDatabasePausedLikely: pausedLikely,
    internalMessage: `[${stage}] ${
      timedOut ? "Supabase request timeout: " : ""
    }${rawText}${
      pausedLikely ? " (INDIKASI: Supabase project/database kemungkinan PAUSED)" : ""
    }`,
    cause: err,
  });
}

export function classifyLlmError(
  err: unknown,
  stage: string
): ChatServiceError {
  if (err instanceof ChatServiceError) return err;

  const rawText = extractRawErrorText(err);
  const lower = rawText.toLowerCase();

  // Cek apakah seluruh model gagal atau error spesifik pada autentikasi / API key / billing
  const has429 =
    /\b429\b/.test(lower) ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests");

  const hasTimeoutOrNetwork =
    isAbortOrTimeoutError(err) ||
    /\b503\b/.test(lower) ||
    /\b504\b/.test(lower) ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("fetch failed") ||
    lower.includes("network") ||
    lower.includes("econnreset") ||
    lower.includes("enotfound");

  const hasAuthOrBilling =
    /\b401\b/.test(lower) ||
    /\b403\b/.test(lower) ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("permission_denied") ||
    lower.includes("billing") ||
    lower.includes("unauthenticated");

  if (has429) {
    return new ChatServiceError({
      code: "LLM_RATE_LIMIT",
      httpStatus: 429,
      retryable: true,
      internalMessage: `[${stage}] ${rawText}`,
      cause: err,
    });
  }

  if (hasTimeoutOrNetwork) {
    return new ChatServiceError({
      code: "LLM_TIMEOUT",
      httpStatus: 504,
      retryable: true,
      internalMessage: `[${stage}] ${rawText}`,
      cause: err,
    });
  }

  if (hasAuthOrBilling) {
    return new ChatServiceError({
      code: "LLM_AUTH_ERROR",
      httpStatus: 503,
      retryable: false,
      internalMessage: `[${stage}] ${rawText}`,
      cause: err,
    });
  }

  return new ChatServiceError({
    code: "UNKNOWN_ERROR",
    httpStatus: 503,
    retryable: true,
    internalMessage: `[${stage}] ${rawText}`,
    cause: err,
  });
}

export function logStructuredChatError(
  error: ChatServiceError,
  meta?: Record<string, unknown>
): void {
  console.error(
    JSON.stringify({
      level: "ERROR",
      service: "ChickAI-RAG",
      timestamp: new Date().toISOString(),
      error_type: error.code,
      http_status: error.httpStatus,
      retryable: error.retryable,
      database_paused_indication: error.isDatabasePausedLikely,
      internal_message: error.message,
      ...meta,
    })
  );
}
