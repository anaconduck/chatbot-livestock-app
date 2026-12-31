"use client";

import React, { useState, useRef, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Send,
  X,
  Loader2,
  BookOpen,
  LogIn,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCcw,
  AlertCircle,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import { useAuth } from "@/lib/auth/context";
import type { ChatMessage, FeedbackValue } from "@/types";

const MAX_GUEST_CHATS = 7;
const GUEST_CHAT_STORAGE_KEY = "tanyaternak_guest_quota_v3";
const GUEST_QUOTA_RESET_MS = 24 * 60 * 60 * 1000; // 24 jam
const CLIENT_CHAT_TIMEOUT_MS = 25_000;
const DEFAULT_FRIENDLY_ERROR =
  "Maaf, sistem sedang mengalami kendala koneksi saat memproses pertanyaanmu. Silakan coba beberapa saat lagi.";

function createLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIsoString(): string {
  return new Date().toISOString();
}

function readGuestQuota(): number {
  if (typeof window === "undefined") return 0;
  localStorage.removeItem("tanyaternak_guest_chat_count");
  const raw = localStorage.getItem(GUEST_CHAT_STORAGE_KEY);
  if (!raw) return 0;

  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      const count = Number(parsed.count) || 0;
      const resetAt = Number(parsed.resetAt) || 0;
      if (resetAt > 0 && Date.now() >= resetAt) {
        localStorage.removeItem(GUEST_CHAT_STORAGE_KEY);
        return 0;
      }
      return Math.max(0, count);
    }
    if (typeof parsed === "number" && parsed > 0) {
      const migrated = {
        count: parsed,
        resetAt: Date.now() + GUEST_QUOTA_RESET_MS,
      };
      localStorage.setItem(GUEST_CHAT_STORAGE_KEY, JSON.stringify(migrated));
      return parsed;
    }
  } catch {
    localStorage.removeItem(GUEST_CHAT_STORAGE_KEY);
  }
  return 0;
}

function saveGuestQuota(nextCount: number): void {
  if (typeof window === "undefined") return;
  let resetAt = Date.now() + GUEST_QUOTA_RESET_MS;
  try {
    const existingRaw = localStorage.getItem(GUEST_CHAT_STORAGE_KEY);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw);
      if (
        existing?.resetAt &&
        Date.now() < existing.resetAt &&
        nextCount < MAX_GUEST_CHATS
      ) {
        resetAt = existing.resetAt;
      }
    }
  } catch {
    // Gunakan resetAt 24 jam dari sekarang
  }
  localStorage.setItem(
    GUEST_CHAT_STORAGE_KEY,
    JSON.stringify({ count: nextCount, resetAt })
  );
}

export const FloatingChatbot: React.FC = () => {
  const pathname = usePathname();
  const { user } = useAuth();

  const isHiddenPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/chat") ||
    pathname.startsWith("/admin");

  const [isOpen, setIsOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [showBubble, setShowBubble] = useState(true);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string>();
  const [guestChatCount, setGuestChatCount] = useState<number>(() =>
    readGuestQuota()
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "initial-greeting",
      conversation_id: "quick-chat",
      role: "assistant",
      content:
        "Hai 👋 Selamat datang di ChickAI Assistant!\n\nSaya asisten virtual cerdas TanyaTernak berbasis dokumen ilmiah, siap membantu menjawab pertanyaan seputar manajemen pakan, kesehatan ternak, biosekuriti, dan kandang.\n\nSilakan tanyakan apa saja yang ingin Anda ketahui.",
      created_at: nowIsoString(),
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const prevMessagesLength = useRef(messages.length);

  useEffect(() => {
    const syncQuota = () => setGuestChatCount(readGuestQuota());
    const initialTimer = setTimeout(syncQuota, 0);
    const interval = setInterval(syncQuota, 60 * 1000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [user, isOpen]);

  useEffect(() => {
    if (isOpen && messagesContainerRef.current && messages.length <= 1) {
      messagesContainerRef.current.scrollTop = 0;
    }
  }, [isOpen, messages.length]);

  useEffect(() => {
    if (messages.length > prevMessagesLength.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    prevMessagesLength.current = messages.length;
  }, [messages]);

  const isGuestLimitReached = !user && guestChatCount >= MAX_GUEST_CHATS;

  const sendQuery = async (
    rawText: string,
    options?: { isRetry?: boolean; retryErrorMsgId?: string }
  ) => {
    const userText = rawText.trim();
    if (!userText || isLoading) return;

    const currentQuota = readGuestQuota();
    if (!user && currentQuota >= MAX_GUEST_CHATS) {
      setGuestChatCount(currentQuota);
      setInput("");
      setMessages((prev) => [
        ...prev,
        {
          id: createLocalId("user"),
          conversation_id: conversationId || "quick-chat",
          role: "user",
          content: userText,
          created_at: nowIsoString(),
        },
        {
          id: createLocalId("limit"),
          conversation_id: conversationId || "quick-chat",
          role: "assistant",
          content: `Anda telah mencapai batas maksimal ${MAX_GUEST_CHATS} kali chat tanpa login. Silakan masuk (login) sebagai pengguna untuk melanjutkan pertanyaan ke-${MAX_GUEST_CHATS + 1} dan berkonsultasi tanpa batas.`,
          created_at: nowIsoString(),
        },
      ]);
      return;
    }

    if (options?.isRetry && options.retryErrorMsgId) {
      setMessages((prev) =>
        prev.filter((m) => m.id !== options.retryErrorMsgId)
      );
    } else {
      setInput("");
      const userMessage: ChatMessage = {
        id: createLocalId("user"),
        conversation_id: conversationId || "quick-chat",
        role: "user",
        content: userText,
        created_at: nowIsoString(),
      };
      setMessages((prev) => [...prev, userMessage]);
    }

    setIsLoading(true);
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      CLIENT_CHAT_TIMEOUT_MS
    );

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: userText,
          ...(conversationId ? { conversation_id: conversationId } : {}),
        }),
      });

      const rawBody = await res.text();
      let data: {
        ok?: boolean;
        answer?: string;
        error?: string;
        conversation_id?: string;
        message_id?: string;
        log_id?: string | null;
        sources?: ChatMessage["sources"];
      } | null = null;

      try {
        data = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data || data.ok === false || !data.answer) {
        const friendlyMsg =
          data?.error && typeof data.error === "string"
            ? data.error
            : DEFAULT_FRIENDLY_ERROR;
        throw new Error(friendlyMsg);
      }

      // Kuota tamu hanya dikurangi apabila permintaan sukses dijawab
      if (!user) {
        const latestCount = readGuestQuota();
        const nextCount = latestCount + 1;
        setGuestChatCount(nextCount);
        saveGuestQuota(nextCount);
      }

      if (data.conversation_id) {
        setConversationId(data.conversation_id);
      }

      const aiMessage: ChatMessage = {
        id: data.message_id || createLocalId("ai"),
        conversation_id: data.conversation_id || conversationId || "quick-chat",
        role: "assistant",
        content: data.answer,
        sources: data.sources || [],
        logId: data.log_id || null,
        userQuery: userText,
        feedback: null,
        isError: false,
        created_at: nowIsoString(),
      };

      setMessages((prev) => [...prev, aiMessage]);
    } catch (err: unknown) {
      let friendlyError = DEFAULT_FRIENDLY_ERROR;
      if (err instanceof DOMException && err.name === "AbortError") {
        friendlyError =
          "Maaf, waktu pemrosesan jawaban habis karena koneksi sedang lambat. Silakan tekan Coba Lagi.";
      } else if (
        err instanceof Error &&
        err.message &&
        !err.message.toLowerCase().includes("failed to fetch") &&
        !err.message.toLowerCase().includes("networkerror") &&
        !err.message.toLowerCase().includes("aborted")
      ) {
        friendlyError = err.message;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: createLocalId("err"),
          conversation_id: conversationId || "quick-chat",
          role: "assistant",
          content: friendlyError,
          isError: true,
          retryQuery: userText,
          created_at: nowIsoString(),
        },
      ]);
    } finally {
      clearTimeout(timeout);
      setIsLoading(false);
    }
  };

  const handleFeedback = async (msg: ChatMessage, value: FeedbackValue) => {
    if (msg.feedback === value) return;

    setMessages((prev) =>
      prev.map((item) =>
        item.id === msg.id ? { ...item, feedback: value } : item
      )
    );

    try {
      await fetch("/api/chat/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          log_id: msg.logId || null,
          conversation_id: msg.conversation_id,
          query: msg.userQuery,
          response: msg.content,
          feedback: value,
        }),
      });
    } catch {
      // Tetap pertahankan status tombol feedback secara optimistik di UI
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendQuery(input);
  };

  if (isHiddenPage) {
    return null;
  }

  const loginRedirectHref = `/login?redirect=${encodeURIComponent(
    pathname || "/"
  )}`;

  return (
    <div className="fixed bottom-3 right-3 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end">
      {/* Expanded Chat Window */}
      {isOpen && (
        <div
          className={`mb-2 sm:mb-3 w-[calc(100vw-1.5rem)] bg-white rounded-2xl shadow-2xl border border-[#E8DCCF] flex flex-col overflow-hidden transition-all duration-200 animate-in fade-in slide-in-from-bottom-5 ${
            isMaximized
              ? "max-w-[calc(100vw-1.5rem)] sm:max-w-[560px] md:max-w-[600px] sm:w-[560px] md:w-[600px] h-[535px] sm:h-[600px] max-h-[calc(100vh-6.75rem)] sm:max-h-[calc(100vh-7.25rem)]"
              : "max-w-[300px] sm:max-w-[380px] sm:w-[380px] h-[390px] sm:h-[460px] max-h-[68vh] sm:max-h-[calc(100vh-10rem)]"
          }`}
        >
          {/* Chat Header */}
          <div className="bg-[#4E2E1E] text-white p-2.5 sm:p-3.5 flex items-center justify-between shadow-sm">
            <div className="flex items-center gap-2 sm:gap-2.5">
              <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/10 border border-white/20 p-0.5 flex items-center justify-center shrink-0">
                <Image
                  src="/images/chatbot/cowboy-robot.png"
                  alt="ChickAI Assistant"
                  width={28}
                  height={28}
                  className="object-contain w-6 h-6 sm:w-7 sm:h-7"
                />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm leading-tight text-[#FAF7F2]">
                  ChickAI Assistant
                </h4>
                <p className="text-[10px] sm:text-[11px] text-[#D8C7B8] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {user
                    ? `Login: ${user.full_name}`
                    : `Kuota Tamu: ${Math.min(
                        guestChatCount,
                        MAX_GUEST_CHATS
                      )}/${MAX_GUEST_CHATS} Chat`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsMaximized((prev) => !prev)}
                className="p-1.5 rounded-lg text-[#D8C7B8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title={isMaximized ? "Perkecil Tampilan" : "Perbesar Tampilan"}
                aria-label={
                  isMaximized ? "Perkecil Tampilan" : "Perbesar Tampilan"
                }
              >
                {isMaximized ? (
                  <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-[#D8C7B8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Tutup Chat"
                aria-label="Tutup Chat"
              >
                <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>
          </div>

          {/* Messages Body */}
          <div
            ref={messagesContainerRef}
            className="flex-1 p-3 sm:p-3.5 overflow-y-auto space-y-3 bg-[#FAF7F2]/60 text-xs sm:text-sm"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2 ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-[#DE992B]/20 flex items-center justify-center shrink-0 border border-[#DE992B]/30 p-0.5">
                    <Image
                      src="/images/chatbot/cowboy-robot.png"
                      alt="ChickAI"
                      width={20}
                      height={20}
                      className="object-contain"
                    />
                  </div>
                )}

                <div
                  className={`max-w-[84%] rounded-2xl p-2.5 sm:p-3 ${
                    msg.role === "user"
                      ? "bg-[#4E2E1E] text-white rounded-br-none shadow-sm"
                      : msg.isError
                      ? "bg-[#FFF8F6] text-[#5C2318] border border-[#F2C6BE] rounded-bl-none shadow-xs"
                      : "bg-white text-[#2C1D13] border border-[#EADBCE] rounded-bl-none shadow-xs"
                  }`}
                >
                  {msg.isError ? (
                    <div className="space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-[#C94A38] shrink-0 mt-0.5" />
                        <p className="whitespace-pre-line leading-relaxed">
                          {msg.content}
                        </p>
                      </div>
                      {msg.retryQuery && (
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() =>
                            sendQuery(msg.retryQuery!, {
                              isRetry: true,
                              retryErrorMsgId: msg.id,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4E2E1E] hover:bg-[#382112] disabled:opacity-50 text-white font-semibold text-[11px] transition-colors cursor-pointer shadow-2xs"
                        >
                          <RotateCcw className="w-3 h-3 text-[#DE992B]" />
                          <span>Coba Lagi</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="whitespace-pre-line leading-relaxed">
                        {msg.content}
                      </p>

                      {/* Sources Preview */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-[#E8DCCF] text-[10px] sm:text-[11px] text-[#7C6A5D]">
                          <p className="font-bold flex items-center gap-1 text-[#4E2E1E] mb-1.5">
                            <BookOpen className="w-3 h-3 text-[#DE992B] shrink-0" />
                            Referensi & Jurnal Ilmiah:
                          </p>
                          <ul className="space-y-1.5">
                            {msg.sources.map((s, idx) => (
                              <li key={idx} className="leading-snug">
                                {s.url ? (
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-start gap-1 text-[#4E2E1E] hover:text-[#DE992B] font-medium hover:underline break-words"
                                  >
                                    <ExternalLink className="w-2.5 h-2.5 text-[#DE992B] shrink-0 mt-0.5" />
                                    <span>
                                      {s.title}
                                      {s.sourceName ? (
                                        <span className="text-[#8C7A70] font-normal">
                                          {" "}
                                          ({s.sourceName})
                                        </span>
                                      ) : null}
                                    </span>
                                  </a>
                                ) : (
                                  <span className="font-medium text-[#4E2E1E]">
                                    • {s.title}
                                    {s.author ? (
                                      <span className="text-[#8C7A70] font-normal">
                                        {" "}
                                        — {s.author}
                                      </span>
                                    ) : null}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Feedback Jempol Atas / Jempol Bawah */}
                      {msg.role === "assistant" && msg.userQuery && (
                        <div className="mt-2.5 pt-2 border-t border-[#F1E8DF] flex items-center justify-between gap-2 text-[10px] text-[#8C7A70]">
                          <span>
                            {msg.feedback
                              ? "Terima kasih atas masukannya!"
                              : "Jawaban membantu?"}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, "up")}
                              title="Jawaban membantu"
                              aria-label="Jawaban membantu"
                              className={`p-1 rounded-lg border transition-colors cursor-pointer ${
                                msg.feedback === "up"
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                                  : "bg-[#FAF7F2] border-[#E8DCCF] text-[#7C6A5D] hover:border-[#4E2E1E] hover:text-[#4E2E1E]"
                              }`}
                            >
                              <ThumbsUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, "down")}
                              title="Jawaban kurang tepat"
                              aria-label="Jawaban kurang tepat"
                              className={`p-1 rounded-lg border transition-colors cursor-pointer ${
                                msg.feedback === "down"
                                  ? "bg-amber-50 border-amber-300 text-amber-800"
                                  : "bg-[#FAF7F2] border-[#E8DCCF] text-[#7C6A5D] hover:border-[#4E2E1E] hover:text-[#4E2E1E]"
                              }`}
                            >
                              <ThumbsDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex gap-2 items-center text-xs text-[#7C6A5D]">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-[#DE992B]/20 flex items-center justify-center shrink-0 p-0.5">
                  <Image
                    src="/images/chatbot/cowboy-robot.png"
                    alt="ChickAI"
                    width={20}
                    height={20}
                    className="object-contain"
                  />
                </div>
                <div className="bg-white border border-[#EADBCE] rounded-2xl px-3 py-2 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE992B]" />
                  <span>ChickAI sedang mengetik jawaban...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Prompts */}
          {!isGuestLimitReached && (
            <div className="px-2.5 sm:px-3 py-1.5 bg-[#FAF7F2] border-t border-[#EADBCE] flex gap-1.5 overflow-x-auto no-scrollbar text-[10px] sm:text-[11px]">
              <button
                type="button"
                onClick={() =>
                  sendQuery("Berapa kebutuhan kalsium ayam layer puncak?")
                }
                className="px-2 py-0.5 rounded-full bg-white border border-[#E0D4C5] text-[#54321D] whitespace-nowrap hover:border-[#DE992B] transition-colors"
              >
                🌾 Kalsium Layer
              </button>
              <button
                type="button"
                onClick={() =>
                  sendQuery("Bagaimana mitigasi penyakit ND dan AI?")
                }
                className="px-2 py-0.5 rounded-full bg-white border border-[#E0D4C5] text-[#54321D] whitespace-nowrap hover:border-[#DE992B] transition-colors"
              >
                🛡️ Biosekuriti ND/AI
              </button>
              <button
                type="button"
                onClick={() =>
                  sendQuery("Suhu optimal kandang closed-house?")
                }
                className="px-2 py-0.5 rounded-full bg-white border border-[#E0D4C5] text-[#54321D] whitespace-nowrap hover:border-[#DE992B] transition-colors"
              >
                🌡️ Suhu Closed House
              </button>
            </div>
          )}

          {/* Guest Quota Notice */}
          {!user && (
            <div
              className={`px-3 py-2 border-t border-[#EADBCE] text-[10px] sm:text-[11px] ${
                isGuestLimitReached
                  ? "bg-[#FFF3E0] text-[#4E2E1E]"
                  : "bg-[#FFF8E8] text-[#6B584A] text-center"
              }`}
            >
              {isGuestLimitReached ? (
                <div className="space-y-2 text-center">
                  <p className="font-semibold text-[#361D10]">
                    Batas {MAX_GUEST_CHATS}x chat tanpa akun telah habis.
                    Silakan login sebagai pengguna untuk lanjut bertanya ke-
                    {MAX_GUEST_CHATS + 1} dan seterusnya.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <Link
                      href={loginRedirectHref}
                      onClick={() => setIsOpen(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4E2E1E] hover:bg-[#382112] text-white font-bold text-[11px] transition-colors shadow-xs"
                    >
                      <LogIn className="w-3 h-3 text-[#DE992B]" />
                      <span>Masuk Sebagai Pengguna</span>
                    </Link>
                    <Link
                      href="/register"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-white border border-[#D8C7B8] hover:border-[#4E2E1E] text-[#4E2E1E] font-bold text-[11px] transition-colors"
                    >
                      Daftar
                    </Link>
                  </div>
                </div>
              ) : (
                <span>
                  Gratis {MAX_GUEST_CHATS - guestChatCount}x chat lagi tanpa
                  login.{" "}
                  <Link
                    href={loginRedirectHref}
                    className="font-bold text-[#965A2E] hover:underline"
                    onClick={() => setIsOpen(false)}
                  >
                    Masuk pengguna
                  </Link>{" "}
                  untuk chat tanpa batas.
                </span>
              )}
            </div>
          )}

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="p-2 sm:p-2.5 bg-white border-t border-[#EADBCE] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isLoading || isGuestLimitReached}
              placeholder={
                isGuestLimitReached
                  ? `Kuota ${MAX_GUEST_CHATS}x habis — silakan login untuk lanjut chat...`
                  : "Tanyakan seputar peternakan & pakan..."
              }
              className="flex-1 bg-[#FAF7F2] border border-[#E5DACD] focus:border-[#DE992B] disabled:opacity-60 disabled:cursor-not-allowed rounded-xl px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-[#2C1D13] outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || isGuestLimitReached || !input.trim()}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#4E2E1E] hover:bg-[#3D2113] disabled:opacity-50 text-white flex items-center justify-center transition-all shrink-0 shadow-sm"
              aria-label="Kirim Pesan"
            >
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Trigger & Greeting Speech Bubble */}
      <div className="flex items-center gap-1.5 sm:gap-3">
        {!isOpen && showBubble && (
          <div className="relative bg-white border border-[#E4D7C9] shadow-md sm:shadow-lg rounded-xl sm:rounded-2xl pl-2.5 pr-1.5 py-1 sm:pl-4 sm:pr-2.5 sm:py-2.5 text-[10px] sm:text-sm text-[#2C1D13] font-medium flex items-center gap-1 sm:gap-2 animate-in fade-in slide-in-from-right-3 duration-300 select-none whitespace-nowrap">
            <button
              onClick={() => setIsOpen(true)}
              className="flex items-center gap-1 sm:gap-2 hover:text-[#DE992B] transition-colors text-left"
              title="Buka ChatBot"
            >
              <span className="text-xs sm:text-lg leading-none">👋</span>
              <span>
                Hai, butuh bantuan? Tanya <strong>ChatBot</strong>
              </span>
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowBubble(false);
              }}
              className="text-[#9E8E82] hover:text-[#361D10] p-0.5 sm:p-1 rounded-full hover:bg-[#FAF7F2] transition-colors shrink-0 ml-0.5 sm:ml-1"
              aria-label="Tutup petunjuk"
            >
              <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>

            <div className="hidden sm:block absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-white border-t border-r border-[#E4D7C9] rotate-45" />
          </div>
        )}

        <button
          onClick={() => setIsOpen(!isOpen)}
          className="group relative w-10 h-10 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-gradient-to-br from-[#965A2E] to-[#54321D] p-0.5 sm:p-1 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 active:scale-95 border-2 border-[#FAF7F2] shrink-0"
          aria-label="Buka Chatbot ChickAI Assistant"
        >
          <div className="w-full h-full rounded-lg sm:rounded-xl bg-[#613619] flex items-center justify-center relative overflow-hidden">
            <Image
              src="/images/chatbot/cowboy-robot.png"
              alt="ChickAI Assistant Mascot"
              width={38}
              height={38}
              className="w-7 h-7 sm:w-[38px] sm:h-[38px] object-contain drop-shadow-md group-hover:scale-110 transition-transform duration-300"
            />
          </div>
        </button>
      </div>
    </div>
  );
};
