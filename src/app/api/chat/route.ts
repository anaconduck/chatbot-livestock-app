import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { sendChatMessage } from "@/lib/ai/chat";
import { recordChatLog } from "@/lib/ai/chatLogger";
import {
  ChatServiceError,
  FRIENDLY_ERROR_MESSAGES,
  logStructuredChatError,
} from "@/lib/ai/errors";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimiter";
import { createClient } from "@/lib/supabase/server";

export const MAX_QUERY_LENGTH = 1000;
export const MAX_REQUESTS_PER_MINUTE = 15;
export const MAX_GUEST_CHATS_SERVER = 7;

const chatRequestSchema = z.object({
  query: z.string().trim().min(1).max(MAX_QUERY_LENGTH),
  conversation_id: z.string().trim().min(1).max(120).optional(),
});

const ANONYMOUS_CHAT_COOKIE = "tanyaternak_chat_visitor";
const GUEST_QUOTA_COOKIE = "tanyaternak_guest_quota";
const ANONYMOUS_CHAT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const GUEST_QUOTA_RESET_MS = 24 * 60 * 60 * 1000; // 24 jam

interface ChatIdentity {
  userId: string;
  authenticated: boolean;
}

interface GuestQuotaState {
  count: number;
  resetAt: number;
}

function readServerGuestQuota(rawValue: string | undefined): GuestQuotaState {
  const now = Date.now();
  if (!rawValue) {
    return { count: 0, resetAt: now + GUEST_QUOTA_RESET_MS };
  }

  try {
    const [countPart, resetPart] = rawValue.split(":");
    const count = Number.parseInt(countPart || "0", 10);
    const resetAt = Number.parseInt(resetPart || "0", 10);
    if (
      !Number.isFinite(count) ||
      !Number.isFinite(resetAt) ||
      resetAt <= now
    ) {
      return { count: 0, resetAt: now + GUEST_QUOTA_RESET_MS };
    }
    return { count: Math.max(0, count), resetAt };
  } catch {
    return { count: 0, resetAt: now + GUEST_QUOTA_RESET_MS };
  }
}

async function getChatIdentity(): Promise<ChatIdentity> {
  const cookieStore = await cookies();
  const isDemoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  // Verifikasi sesi Supabase asli terlebih dahulu
  const hasSupabaseAuthCookie = cookieStore
    .getAll()
    .some((c) => c.name.startsWith("sb-") && Boolean(c.value));

  if (hasSupabaseAuthCookie) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (!authError && user) {
        return {
          userId: user.id,
          authenticated: true,
        };
      }
    } catch {
      // Sesi tetap berjalan sebagai pengunjung anonim bila auth sementara tidak tersedia
    }
  }

  // Fallback cookie role HANYA diizinkan saat mode demo aktif
  if (isDemoMode) {
    const roleCookie = cookieStore.get("tanyaternak_role")?.value;
    if (roleCookie === "USER" || roleCookie === "ADMIN") {
      return {
        userId: `user-${roleCookie.toLowerCase()}`,
        authenticated: true,
      };
    }
  }

  const existingVisitorId = cookieStore.get(ANONYMOUS_CHAT_COOKIE)?.value;
  const visitorId =
    existingVisitorId && /^[0-9a-f-]{36}$/i.test(existingVisitorId)
      ? existingVisitorId
      : crypto.randomUUID();

  if (!existingVisitorId || existingVisitorId !== visitorId) {
    cookieStore.set(ANONYMOUS_CHAT_COOKIE, visitorId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ANONYMOUS_CHAT_COOKIE_MAX_AGE,
    });
  }

  return {
    userId: `guest-${visitorId}`,
    authenticated: false,
  };
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let parsedQuery = "";
  let parsedConversationId: string | undefined;
  let userIdentifier = "guest-unknown";

  try {
    const cookieStore = await cookies();
    const identity = await getChatIdentity();
    userIdentifier = identity.userId;

    const requestBody: unknown = await req.json().catch(() => null);
    const parsedBody = chatRequestSchema.safeParse(requestBody);

    if (!parsedBody.success) {
      return NextResponse.json(
        {
          ok: false,
          error: `Pertanyaan wajib diisi dan maksimal ${MAX_QUERY_LENGTH} karakter.`,
          error_type: "VALIDATION_ERROR",
          retryable: false,
        },
        { status: 400 }
      );
    }

    parsedQuery = parsedBody.data.query;
    parsedConversationId = parsedBody.data.conversation_id;

    // Cek kuota tamu di sisi server menggunakan cookie HttpOnly (bukan hanya localStorage)
    const guestQuota = !identity.authenticated
      ? readServerGuestQuota(cookieStore.get(GUEST_QUOTA_COOKIE)?.value)
      : null;

    if (
      !identity.authenticated &&
      guestQuota &&
      guestQuota.count >= MAX_GUEST_CHATS_SERVER
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: `Anda telah mencapai batas maksimal ${MAX_GUEST_CHATS_SERVER} kali chat tanpa login. Silakan masuk (login) untuk melanjutkan percakapan tanpa batas.`,
          error_type: "VALIDATION_ERROR",
          retryable: false,
        },
        { status: 429 }
      );
    }

    const clientIp = getClientIp(req.headers);
    const rateLimitKey = identity.authenticated
      ? `user:${identity.userId}`
      : `guest:${clientIp}`;
    const rateCheck = checkRateLimit(
      rateLimitKey,
      MAX_REQUESTS_PER_MINUTE,
      60 * 1000
    );

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Terlalu banyak permintaan. Silakan tunggu ${rateCheck.resetInSeconds} detik sebelum mencoba kembali.`,
          error_type: "LLM_RATE_LIMIT",
          retryable: true,
        },
        {
          status: 429,
          headers: {
            "Retry-After": rateCheck.resetInSeconds.toString(),
          },
        }
      );
    }

    const response = await sendChatMessage({
      query: parsedQuery,
      conversation_id: parsedConversationId,
      user: identity.userId,
    });

    // Kuota tamu server hanya bertambah jika jawaban AI berhasil diterima
    if (!identity.authenticated && guestQuota) {
      const nextCount = guestQuota.count + 1;
      const maxAgeSeconds = Math.max(
        60,
        Math.ceil((guestQuota.resetAt - Date.now()) / 1000)
      );
      cookieStore.set(
        GUEST_QUOTA_COOKIE,
        `${nextCount}:${guestQuota.resetAt}`,
        {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: maxAgeSeconds,
        }
      );
    }

    // Logging opsional ke chat_logs (aman walaupun tabel chat_logs belum dibuat)
    const logId = await recordChatLog({
      conversationId: response.conversation_id,
      userIdentifier: identity.userId,
      query: parsedQuery,
      response: response.answer,
      sourcesCount: response.sources.length,
      isError: false,
      errorType: null,
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      ok: true,
      answer: response.answer,
      conversation_id: response.conversation_id,
      message_id: response.message_id,
      log_id: logId,
      sources: response.sources,
      authenticated: identity.authenticated,
    });
  } catch (err: unknown) {
    const classified =
      err instanceof ChatServiceError
        ? err
        : new ChatServiceError({
            code: "UNKNOWN_ERROR",
            httpStatus: 503,
            retryable: true,
            internalMessage:
              err instanceof Error
                ? `${err.name}: ${err.message}`
                : String(err),
            cause: err,
          });

    logStructuredChatError(classified, {
      conversation_id: parsedConversationId || null,
      user_identifier: userIdentifier,
      latency_ms: Date.now() - startedAt,
    });

    let logId: string | null = null;
    if (parsedQuery) {
      logId = await recordChatLog({
        conversationId: parsedConversationId,
        userIdentifier,
        query: parsedQuery,
        response: classified.publicMessage,
        sourcesCount: 0,
        isError: true,
        errorType: classified.code,
        latencyMs: Date.now() - startedAt,
      });
    }

    const safeStatus =
      classified.httpStatus >= 400 && classified.httpStatus !== 500
        ? classified.httpStatus
        : 503;

    return NextResponse.json(
      {
        ok: false,
        error:
          classified.publicMessage || FRIENDLY_ERROR_MESSAGES.UNKNOWN_ERROR,
        error_type: classified.code,
        retryable: classified.retryable,
        log_id: logId,
      },
      { status: safeStatus }
    );
  }
}
