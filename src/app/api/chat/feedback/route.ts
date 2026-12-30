import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { saveChatFeedback } from "@/lib/ai/chatLogger";
import { checkRateLimit } from "@/lib/security/rateLimiter";

const feedbackRequestSchema = z.object({
  log_id: z.string().uuid().nullish(),
  conversation_id: z.string().trim().max(120).optional(),
  query: z.string().trim().max(1000).optional(),
  response: z.string().trim().max(8000).optional(),
  feedback: z.enum(["up", "down"]),
});

export async function POST(req: NextRequest) {
  try {
    const forwarded = req.headers.get("x-forwarded-for");
    const clientIp = forwarded?.split(",")[0]?.trim() || "unknown";
    const rateCheck = checkRateLimit(`feedback:${clientIp}`, 30, 60 * 1000);

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Terlalu banyak pengiriman masukan. Silakan coba sesaat lagi.",
        },
        { status: 429 }
      );
    }

    const rawBody: unknown = await req.json().catch(() => null);
    const parsed = feedbackRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: "Format masukan penilaian tidak valid.",
        },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const visitorId =
      cookieStore.get("tanyaternak_chat_visitor")?.value || "visitor";

    const result = await saveChatFeedback({
      logId: parsed.data.log_id || undefined,
      conversationId: parsed.data.conversation_id,
      userIdentifier: visitorId,
      query: parsed.data.query,
      response: parsed.data.response,
      feedback: parsed.data.feedback,
    });

    return NextResponse.json({
      ok: true,
      saved: result.saved,
      feedback: parsed.data.feedback,
    });
  } catch (err: unknown) {
    console.error(
      JSON.stringify({
        level: "ERROR",
        service: "ChickAI-Feedback",
        timestamp: new Date().toISOString(),
        internal_message: err instanceof Error ? err.message : String(err),
      })
    );

    return NextResponse.json(
      {
        ok: false,
        error: "Maaf, penilaian belum dapat disimpan saat ini.",
      },
      { status: 503 }
    );
  }
}
