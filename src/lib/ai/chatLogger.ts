import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ChatErrorCode, FeedbackValue } from "@/types";

export interface RecordChatLogInput {
  conversationId?: string;
  userIdentifier?: string;
  query: string;
  response: string;
  sourcesCount?: number;
  isError: boolean;
  errorType?: ChatErrorCode | null;
  latencyMs?: number;
}

export interface UpdateChatFeedbackInput {
  logId?: string;
  conversationId?: string;
  userIdentifier?: string;
  query?: string;
  response?: string;
  feedback: FeedbackValue;
}

function isRealSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return (
    Boolean(url) &&
    !url.includes("dummy-project.supabase.co") &&
    Boolean(serviceKey) &&
    serviceKey !== "dummy-service-role-key"
  );
}

/**
 * Mencatat transaksi chat secara opsional ke public.chat_logs (bila tabel tersebut dibuat).
 * Jika tabel belum dibuat di Supabase, fungsi ini akan langsung melewati tanpa error.
 */
export async function recordChatLog(
  input: RecordChatLogInput
): Promise<string | null> {
  if (!isRealSupabaseConfigured()) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from("chat_logs")
      .insert([
        {
          conversation_id: input.conversationId || null,
          user_identifier: input.userIdentifier || null,
          query: input.query,
          response: input.response,
          sources_count: input.sourcesCount ?? 0,
          is_error: input.isError,
          error_type: input.errorType || null,
          latency_ms: input.latencyMs ?? null,
        },
      ])
      .select("id")
      .abortSignal(controller.signal)
      .single();

    if (error) {
      return null;
    }

    return data?.id ? String(data.id) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Menyimpan feedback Jempol Atas ('up') / Jempol Bawah ('down') ke public.chat_logs (opsional).
 */
export async function saveChatFeedback(
  input: UpdateChatFeedbackInput
): Promise<{ saved: boolean }> {
  if (!isRealSupabaseConfigured()) {
    return { saved: false };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const adminClient = createAdminClient();
    const nowIso = new Date().toISOString();

    if (input.logId) {
      const { data, error } = await adminClient
        .from("chat_logs")
        .update({
          user_feedback: input.feedback,
          feedback_updated_at: nowIso,
        })
        .eq("id", input.logId)
        .select("id")
        .abortSignal(controller.signal)
        .maybeSingle();

      if (!error && data?.id) {
        return { saved: true };
      }
    }

    if (input.query) {
      const { error: insertError } = await adminClient
        .from("chat_logs")
        .insert([
          {
            conversation_id: input.conversationId || null,
            user_identifier: input.userIdentifier || null,
            query: input.query,
            response: input.response || null,
            sources_count: 0,
            is_error: false,
            user_feedback: input.feedback,
            feedback_updated_at: nowIso,
          },
        ])
        .abortSignal(controller.signal);

      if (!insertError) {
        return { saved: true };
      }
    }

    return { saved: false };
  } catch {
    return { saved: false };
  } finally {
    clearTimeout(timeout);
  }
}
