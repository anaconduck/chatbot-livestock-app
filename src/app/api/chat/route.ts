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
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { createClient } from "@/lib/supabase/server";

export const MAX_QUERY_LENGTH = 1000;
export const MAX_REQUESTS_PER_MINUTE = 15;

const chatRequestSchema = z.object({
  query: z.string().trim().min(1).max(MAX_QUERY_LENGTH),
  conversation_id: z.string().trim().min(1).max(120).optional(),
});

const ANONYMOUS_CHAT_COOKIE = "tanyaternak_chat_visitor";
const ANONYMOUS_CHAT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

interface ChatIdentity {
  userId: string;
  authenticated: boolean;
}

async function getChatIdentity(): Promise<ChatIdentity> {
  const cookieStore = await cookies();
  const roleCookie = cookieStore.get("tanyaternak_role")?.value;

  if (roleCookie === "USER" || roleCookie === "ADMIN") {
    return {
      userId: `user-${roleCookie.toLowerCase()}`,
      authenticated: true,
    };
  }

  const hasSupabaseAuthCookie = cookieStore
    .getAll()
    .some((c) => c.name.startsWith("sb-"));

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

    const forwarded = req.headers.get("x-forwarded-for");
    const clientIp = forwarded?.split(",")[0]?.trim() || "unknown";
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
