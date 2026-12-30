import { describe, it, expect } from "vitest";
import { DEFAULT_LLM_TIMEOUT_MS } from "@/lib/env";
import {
  SYSTEM_INSTRUCTION,
  shouldAttachLivestockReferences,
} from "@/lib/ai/chat";
import {
  classifyLlmError,
  classifySupabaseError,
} from "@/lib/ai/errors";

describe("Guardrail Chatbot Peternakan (Non-RAG + Gemini Murni)", () => {
  it("memiliki batas default LLM_TIMEOUT_MS yang aman untuk serverless", () => {
    expect(DEFAULT_LLM_TIMEOUT_MS).toBe(18000);
    expect(DEFAULT_LLM_TIMEOUT_MS).toBeLessThan(30000);
  });

  it("memuat ke-6 aturan guardrail domain peternakan pada System Prompt", () => {
    expect(SYSTEM_INSTRUCTION).toContain("AKURASI ILMIAH & ANTI-HALUSINASI");
    expect(SYSTEM_INSTRUCTION).toContain("PERINGATAN DARURAT");
    expect(SYSTEM_INSTRUCTION).toContain("Antraks");
    expect(SYSTEM_INSTRUCTION).toContain("LARANGAN KERAS DOSIS OBAT KERAS");
    expect(SYSTEM_INSTRUCTION).toMatch(/\bml\b/);
    expect(SYSTEM_INSTRUCTION).toMatch(/\bcc\b/);
    expect(SYSTEM_INSTRUCTION).toMatch(/\bmg\b/);
    expect(SYSTEM_INSTRUCTION).toContain("GEJALA TIDAK LENGKAP / AMBIGU");
    expect(SYSTEM_INSTRUCTION).toContain("KNOWLEDGE GAP");
    expect(SYSTEM_INSTRUCTION).toContain("OUT-OF-SCOPE");
  });

  it("menyaring lampiran referensi jurnal agar tidak muncul di sapaan atau penolakan Out-of-Scope", () => {
    expect(
      shouldAttachLivestockReferences("halo", "Halo! Ada yang bisa dibantu?")
    ).toBe(false);

    expect(
      shouldAttachLivestockReferences(
        "buatkan kode python",
        "Maaf, pertanyaan tersebut berada di luar bidang peternakan. Saya khusus membantu menjawab pertanyaan seputar peternakan."
      )
    ).toBe(false);

    expect(
      shouldAttachLivestockReferences(
        "harga pakan pokphand hari ini",
        "Maaf, ChickAI tidak memiliki akses data harga pasar real-time harian."
      )
    ).toBe(false);

    expect(
      shouldAttachLivestockReferences(
        "Bagaimana mitigasi penyakit ND dan AI?",
        "Mitigasi penyakit Newcastle Disease (ND) dan Avian Influenza (AI) dilakukan melalui biosekuriti 3 zona dan vaksinasi terjadwal."
      )
    ).toBe(true);
  });

  it("mengklasifikasikan error teknis tanpa membocorkan raw error atau HTTP 500", () => {
    const pausedErr = classifySupabaseError(
      new Error("HTTP 540: Supabase project is paused"),
      "supabase.connection"
    );
    expect(pausedErr.code).toBe("SUPABASE_ERROR");
    expect(pausedErr.isDatabasePausedLikely).toBe(true);
    expect(pausedErr.httpStatus).not.toBe(500);
    expect(pausedErr.publicMessage).not.toContain("540");

    const rateLimitErr = classifyLlmError(
      new Error("[gemini-3.8-flash] HTTP 429 (RESOURCE_EXHAUSTED): Quota exceeded"),
      "gemini.generateContent"
    );
    expect(rateLimitErr.code).toBe("LLM_RATE_LIMIT");
    expect(rateLimitErr.httpStatus).toBe(429);
    expect(rateLimitErr.publicMessage).not.toContain("RESOURCE_EXHAUSTED");

    const timeoutErr = classifyLlmError(
      new DOMException("The operation was aborted", "AbortError"),
      "gemini.generateContent"
    );
    expect(timeoutErr.code).toBe("LLM_TIMEOUT");
    expect(timeoutErr.httpStatus).toBe(504);

    const authErr = classifyLlmError(
      new Error("HTTP 403 (PERMISSION_DENIED): API_KEY_INVALID on project #12345"),
      "gemini.generateContent"
    );
    expect(authErr.code).toBe("LLM_AUTH_ERROR");
    expect(authErr.httpStatus).toBe(503);
    expect(authErr.publicMessage).not.toContain("12345");
    expect(authErr.publicMessage).not.toContain("API_KEY_INVALID");
  });
});
