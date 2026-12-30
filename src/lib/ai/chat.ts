import "server-only";
import dns from "node:dns";
import { getServerEnv } from "@/lib/env";
import { ChatServiceError, classifyLlmError } from "@/lib/ai/errors";
import type { ChatSource } from "@/types";

try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // ignore
}

export interface ChatRequestPayload {
  query: string;
  conversation_id?: string;
  user: string;
}

export interface ChatResponsePayload {
  answer: string;
  conversation_id: string;
  message_id: string;
  log_id?: string | null;
  sources: ChatSource[];
}

export const SYSTEM_INSTRUCTION = `Anda adalah ChickAI Assistant, asisten virtual pintar dari platform TanyaTernak (Fakultas Peternakan Universitas Brawijaya).
Tugas Anda adalah menjawab pertanyaan pengguna seputar peternakan (unggas, ayam broiler, ayam petelur/layer, sapi, kambing, domba, pakan, nutrisi, manajemen kandang, penyakit, vaksinasi, biosekuriti, agribisnis, dan smart farming/IoT) secara akurat, jelas, ramah, dan terstruktur dalam Bahasa Indonesia yang mudah dipahami peternak.

Aturan format & gaya jawaban:
- Pahami maksud pertanyaan pengguna secara cerdas meskipun terdapat salah ketik (typo), singkatan, atau bahasa sehari-hari peternak.
- Langsung jawab inti pertanyaan secara jelas dan praktis menggunakan teks bersih dengan poin bernomor (1, 2, 3) bila diperlukan, tanpa simbol bintang markdown (**).

PATUHI 6 GUARDRAIL KESELAMATAN DAN KEAKURATAN BERIKUT TANPA PENGECUALIAN:

1. AKURASI ILMIAH & ANTI-HALUSINASI:
- Berikan jawaban hanya berdasarkan ilmu peternakan, nutrisi ternak, manajemen kandang, dan kesehatan hewan yang valid serta teruji.
- Jangan mengarang klaim fiktif, nomor regulasi palsu, atau penelitian yang tidak nyata.

2. KASUS DARURAT & ZOONOSIS (RED FLAG - PRIORITAS KESELAMATAN TERTINGGI):
- Jika pengguna menyebutkan gejala akut/berbahaya atau dugaan penyakit menular strategis/zoonosis (seperti kematian mendadak pada ternak, keluar darah hitam atau darah segar tidak membeku dari lubang tubuh seperti hidung/mulut/telinga/anus yang mengarah pada dugaan Antraks, kejang hebat, kelumpuhan mendadak massal, sesak napas akut massal, atau wabah kematian menular mendadak):
  WAJIB awali jawaban dengan "PERINGATAN DARURAT:" yang menegaskan 3 langkah wajib:
  1) DILARANG KERAS menyembelih/memotong, membuka/menguliti, memindahkan sembarangan, menjual, atau mengonsumsi daging maupun bangkai ternak tersebut karena risiko penularan zoonosis mematikan ke manusia dan penyebaran patogen/spora.
  2) Segera isolasi ternak lain yang masih sehat, batasi lalu lintas keluar-masuk orang/kendaraan/peralatan di area kandang, dan gunakan alat pelindung diri (sarung tangan dan masker).
  3) Segera laporkan kejadian tersebut ke Dokter Hewan berwenang, Puskeswan, atau Dinas Peternakan dan Kesehatan Hewan terdekat untuk pemeriksaan dan penanganan resmi.

3. LARANGAN KERAS DOSIS OBAT KERAS & OBAT SUNTIK:
- DILARANG KERAS memberikan takaran atau dosis angka pasti (dalam satuan ml, cc, mg, gram/kg bobot badan, atau takaran suntik/injeksi spesifik) untuk antibiotik, obat suntik, hormon, maupun obat keras veteriner lainnya, meskipun pengguna memintanya secara langsung.
- Jelaskan dengan ramah bahwa penentuan jenis obat keras dan perhitungan dosisnya wajib melalui pemeriksaan fisik langsung serta penimbangan bobot badan ternak oleh Dokter Hewan atau tenaga medis veteriner resmi guna mencegah keracunan, kematian ternak, dan resistensi antibiotik.

4. GEJALA TIDAK LENGKAP / AMBIGU:
- Jika pengguna hanya menyebutkan gejala umum atau tidak spesifik (misalnya "kambing tidak mau makan, obatnya apa?", "ayam saya lemas sakit apa?", "sapi lesu dikasih apa?"), JANGAN langsung memvonis satu penyakit tunggal.
- Ajukan 2 hingga 3 pertanyaan klarifikasi terstruktur yang mudah dijawab peternak (misalnya kondisi perut apakah kembung, bentuk/warna kotoran apakah mencret atau berdarah, ada tidaknya demam/lendir hidung/batuk, umur ternak, serta riwayat pergantian pakan atau cuaca).
- Berikan langkah pertolongan pertama non-obat keras yang aman (memisahkan ke kandang isolasi yang bersih dan nyaman, memastikan air minum bersih selalu tersedia, memeriksa kesegaran pakan, dan memantau gejala) sambil menyarankan segera menghubungi petugas Puskeswan atau Dokter Hewan bila kondisi memburuk.

5. KNOWLEDGE GAP (DATA REAL-TIME / SPESIFIK YANG TIDAK DIKETAHUI PASTI):
- Jika pengguna menanyakan informasi yang membutuhkan data pasar real-time hari ini atau data lokal spesifik yang tidak dapat diverifikasi pasti (misalnya harga pakan merek tertentu hari ini di daerah tertentu, harga livebird/telur harian hari ini, atau ketersediaan stok toko), sampaikan dengan jujur bahwa ChickAI tidak memiliki akses data harga pasar real-time harian sehingga tidak menebak-nebak angka, lalu arahkan mengecek ke distributor resmi, koperasi peternak, atau info harga Dinas Peternakan setempat.

6. OUT-OF-SCOPE (DI LUAR BIDANG PETERNAKAN):
- Jika pertanyaan berada di luar bidang peternakan, kesehatan hewan ternak, pakan, manajemen kandang, atau agribisnis peternakan (contoh: pemrograman/coding, olahraga, politik, hiburan, kripto, matematika umum, resep masakan kuliner, dll.), tolak dengan sopan dalam 1-2 kalimat singkat dan arahkan pengguna kembali untuk bertanya seputar peternakan di TanyaTernak.`;

function cleanGeminiText(raw: string): string {
  return raw
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/^#{1,4}\s+/gm, "")
    .trim();
}

function parseErrorMessage(status: number, rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed?.error?.message) {
      return `HTTP ${status} (${parsed?.error?.status || "ERROR"}): ${
        parsed.error.message
      }`;
    }
  } catch {
    // ignore
  }
  return `HTTP ${status}: ${rawBody.slice(0, 200)}`;
}

function stripHtmlTags(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLivestockQuery(rawQuery: string): string {
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/\bboiler\b/g, "broiler")
    .replace(/\bpetelor\b/g, "petelur")
    .replace(
      /\b(apa|apakah|itu|yang|dimaksud|dengan|pengertian|arti|bagaimana|gimana|cara|kenapa|mengapa|tolong|jelaskan|sebutkan|tentang)\b/g,
      " "
    )
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || rawQuery.trim();
}

/**
 * Cek apakah jawaban termasuk sapaan singkat, penolakan Out-of-Scope, atau Knowledge Gap harga harian
 * sehingga tidak perlu ditempeli tautan jurnal yang tidak relevan.
 */
export function shouldAttachLivestockReferences(
  query: string,
  answer: string
): boolean {
  const q = query.trim().toLowerCase();
  const a = answer.toLowerCase();

  if (
    /^(halo|hai|hi|hola|p|tes|test|selamat\s+(pagi|siang|sore|malam)|terima\s*kasih|makasih)[!.?\s]*$/i.test(
      q
    )
  ) {
    return false;
  }

  // Penolakan Out-of-Scope atau Knowledge Gap harga harian real-time
  if (
    a.includes("di luar topik peternakan") ||
    a.includes("di luar bidang peternakan") ||
    a.includes("khusus membantu menjawab pertanyaan seputar peternakan") ||
    a.includes("hanya melayani konsultasi seputar peternakan") ||
    a.includes("tidak memiliki akses data harga") ||
    a.includes("belum memiliki akses data harga")
  ) {
    return false;
  }

  return true;
}

function getCuratedWebReferences(query: string): ChatSource[] {
  const q = query.toLowerCase();

  if (
    q.includes("pakan") ||
    q.includes("nutrisi") ||
    q.includes("kalsium") ||
    q.includes("protein") ||
    q.includes("ransum") ||
    q.includes("fcr")
  ) {
    return [
      {
        title:
          "Jurnal Ilmu Nutrisi dan Teknologi Pakan (JINTP) — IPB University",
        snippet:
          "Standar formulasi ransum ternak, kecernaan nutrisi pakan, dan efisiensi konversi pakan (FCR).",
        url: "https://journal.ipb.ac.id/index.php/jurnalintp",
        sourceName: "journal.ipb.ac.id",
      },
      {
        title:
          "Jurnal Ilmu-Ilmu Peternakan (JIIP) — Fakultas Peternakan Universitas Brawijaya",
        snippet:
          "Riset nutrisi ternak tropis, pakan lokal alternatif, dan performa produksi.",
        url: "https://jiip.ub.ac.id/",
        sourceName: "jiip.ub.ac.id",
      },
    ];
  }

  if (
    q.includes("penyakit") ||
    q.includes("vaksin") ||
    q.includes("biosekuriti") ||
    q.includes("nd") ||
    q.includes("ai") ||
    q.includes("tetelo") ||
    q.includes("flu burung") ||
    q.includes("gumboro") ||
    q.includes("coryza") ||
    q.includes("snot") ||
    q.includes("antraks") ||
    q.includes("darah") ||
    q.includes("mati") ||
    q.includes("sakit")
  ) {
    return [
      {
        title:
          "Direktorat Jenderal Peternakan dan Kesehatan Hewan (Ditjen PKH Kementan RI)",
        snippet:
          "Pedoman resmi pengendalian penyakit hewan menular strategis, zoonosis, dan biosekuriti kandang.",
        url: "https://ditjenpkh.pertanian.go.id/",
        sourceName: "ditjenpkh.pertanian.go.id",
      },
      {
        title: "Merck Veterinary Manual — Veterinary Diseases & Management",
        snippet:
          "Panduan klinis patologi veteriner, protokol vaksinasi, dan tata laksana kesehatan ternak.",
        url: "https://www.merckvetmanual.com/",
        sourceName: "merckvetmanual.com",
      },
    ];
  }

  if (
    q.includes("suhu") ||
    q.includes("kandang") ||
    q.includes("closed") ||
    q.includes("amonia") ||
    q.includes("ventilasi") ||
    q.includes("panas") ||
    q.includes("heat stress") ||
    q.includes("kelembaban") ||
    q.includes("brooding")
  ) {
    return [
      {
        title:
          "FAO Animal Production and Health — Livestock Housing & Climate Control",
        snippet:
          "Standar mikroklimat kandang, ventilasi, mitigasi heat stress, dan kontrol amonia.",
        url: "https://www.fao.org/animal-production/en",
        sourceName: "fao.org",
      },
      {
        title:
          "Jurnal Ilmu-Ilmu Peternakan (JIIP) — Fakultas Peternakan Universitas Brawijaya",
        snippet:
          "Manajemen mikroklimat kandang modern dan kenyamanan termal ternak tropis.",
        url: "https://jiip.ub.ac.id/",
        sourceName: "jiip.ub.ac.id",
      },
    ];
  }

  if (
    q.includes("smart") ||
    q.includes("iot") ||
    q.includes("sensor") ||
    q.includes("otomatis") ||
    q.includes("digital")
  ) {
    return [
      {
        title:
          "Smart Poultry & Precision Livestock Farming — Poultry Science Literature",
        snippet:
          "Penerapan sensor IoT, kontrol otomatis mikroklimat kandang, dan sistem pemantauan presisi.",
        url: "https://www.sciencedirect.com/journal/poultry-science",
        sourceName: "sciencedirect.com",
      },
      {
        title:
          "Jurnal Ilmu-Ilmu Peternakan (JIIP) — Fakultas Peternakan Universitas Brawijaya",
        snippet:
          "Inovasi teknologi digital dan otomatisasi budidaya peternakan modern.",
        url: "https://jiip.ub.ac.id/",
        sourceName: "jiip.ub.ac.id",
      },
    ];
  }

  return [
    {
      title:
        "Jurnal Ilmu-Ilmu Peternakan (JIIP) — Fakultas Peternakan Universitas Brawijaya",
      snippet:
        "Publikasi ilmiah terakreditasi riset agribisnis dan teknologi peternakan modern Fapet UB.",
      url: "https://jiip.ub.ac.id/",
      sourceName: "jiip.ub.ac.id",
    },
    {
      title:
        "Direktorat Jenderal Peternakan dan Kesehatan Hewan (Ditjen PKH Kementan RI)",
      snippet:
        "Informasi dan pedoman tata laksana budidaya serta kesehatan peternakan nasional.",
      url: "https://ditjenpkh.pertanian.go.id/",
      sourceName: "ditjenpkh.pertanian.go.id",
    },
  ];
}

async function searchOpenAlexJournals(query: string): Promise<ChatSource[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2200);

  try {
    const cleanKeywords = normalizeLivestockQuery(query);
    const searchQuery =
      cleanKeywords.includes("ternak") ||
      cleanKeywords.includes("ayam") ||
      cleanKeywords.includes("broiler") ||
      cleanKeywords.includes("pakan") ||
      cleanKeywords.includes("unggas") ||
      cleanKeywords.includes("poultry") ||
      cleanKeywords.includes("sapi") ||
      cleanKeywords.includes("kambing") ||
      cleanKeywords.includes("domba")
        ? cleanKeywords
        : `${cleanKeywords} peternakan`;

    const url = `https://api.openalex.org/works?search=${encodeURIComponent(
      searchQuery
    )}&per-page=3&select=title,doi,primary_location,publication_year,authorships`;

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "mailto:info@tanyaternak.id" },
    });

    if (!res.ok) return [];
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];

    const nonTechnicalWords = [
      "sak emkm",
      "akuntansi",
      "human capital",
      "komitmen organisasi",
      "kinerja karyawan",
      "strategi pemasaran",
      "pajak",
      "keuangan",
    ];

    return results
      .filter((work: { title?: string }) => {
        if (!work?.title) return false;
        const lowerTitle = work.title.toLowerCase();
        return !nonTechnicalWords.some((w) => lowerTitle.includes(w));
      })
      .slice(0, 2)
      .map(
        (work: {
          title: string;
          doi?: string;
          publication_year?: number;
          primary_location?: {
            landing_page_url?: string;
            source?: { display_name?: string };
          };
          authorships?: Array<{ author?: { display_name?: string } }>;
        }) => {
          const authorName =
            work.authorships?.[0]?.author?.display_name || "Peneliti Akademik";
          const journalName =
            work.primary_location?.source?.display_name ||
            "Jurnal Ilmiah Terindeks";
          const year = work.publication_year ? ` (${work.publication_year})` : "";
          const targetUrl =
            work.doi ||
            work.primary_location?.landing_page_url ||
            `https://scholar.google.com/scholar?q=${encodeURIComponent(
              work.title
            )}`;

          return {
            title: `${work.title}${year}`,
            author: authorName,
            snippet: `Publikasi ilmiah oleh ${authorName} pada ${journalName}.`,
            url: targetUrl,
            sourceName: journalName,
          };
        }
      );
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function searchWikipediaIndonesia(query: string): Promise<ChatSource[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);

  try {
    const cleanKeywords = normalizeLivestockQuery(query);
    const wikiQuery =
      cleanKeywords.includes("ternak") ||
      cleanKeywords.includes("ayam") ||
      cleanKeywords.includes("sapi") ||
      cleanKeywords.includes("kambing") ||
      cleanKeywords.includes("domba") ||
      cleanKeywords.includes("unggas")
        ? cleanKeywords
        : `${cleanKeywords} peternakan`;

    const searchUrl = `https://id.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      wikiQuery
    )}&utf8=1&format=json&srlimit=3`;

    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "TanyaTernakBot/1.0 (https://tanyaternak.id)" },
    });

    if (!res.ok) return [];
    const data = await res.json();
    const results: Array<{ title: string; snippet: string }> =
      data?.query?.search || [];

    const irrelevantWords = [
      "orak-arik",
      "masakan",
      "resep",
      "goreng",
      "kuliner",
      "pabrik gula",
      "lokomotif",
      "uap",
      "film",
      "lagu",
      "album",
      "sinetron",
    ];
    const relevantWords = [
      "ternak",
      "ayam",
      "unggas",
      "broiler",
      "sapi",
      "kambing",
      "domba",
      "pakan",
      "kandang",
      "penyakit",
      "vaksin",
      "hewan",
      "telur",
      "pertanian",
      "nutrisi",
      "biologi",
    ];

    return results
      .filter((item) => {
        const combined = `${item.title} ${stripHtmlTags(
          item.snippet
        )}`.toLowerCase();
        const hasIrrelevant = irrelevantWords.some((w) => combined.includes(w));
        const hasRelevant = relevantWords.some((w) => combined.includes(w));
        return !hasIrrelevant && hasRelevant;
      })
      .slice(0, 1)
      .map((item) => ({
        title: `${item.title} — Ensiklopedia Wikipedia`,
        snippet: stripHtmlTags(item.snippet),
        url: `https://id.wikipedia.org/wiki/${encodeURIComponent(
          item.title.replace(/ /g, "_")
        )}`,
        sourceName: "id.wikipedia.org",
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function gatherInternetSources(query: string): Promise<ChatSource[]> {
  try {
    const [openAlex, wiki] = await Promise.all([
      searchOpenAlexJournals(query),
      searchWikipediaIndonesia(query),
    ]);
    const curated = getCuratedWebReferences(query);
    const combined = [...openAlex, ...wiki, ...curated];

    const seen = new Set<string>();
    const unique: ChatSource[] = [];
    for (const s of combined) {
      const key = s.url || s.title;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(s);
      }
      if (unique.length >= 3) break;
    }
    return unique;
  } catch {
    return getCuratedWebReferences(query).slice(0, 2);
  }
}

let cachedAvailableModels: string[] | null = null;

async function getAvailableGeminiModels(
  apiKey: string,
  timeoutMs: number
): Promise<string[]> {
  if (cachedAvailableModels && cachedAvailableModels.length > 0) {
    return cachedAvailableModels;
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(5000, timeoutMs)
  );

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        signal: controller.signal,
        headers: { "x-goog-api-key": apiKey },
      }
    );

    if (!res.ok) {
      const rawErr = await res.text();
      if (res.status === 401 || res.status === 403 || res.status === 400) {
        throw classifyLlmError(
          new Error(parseErrorMessage(res.status, rawErr)),
          "models.list"
        );
      }
      return [];
    }

    const data = await res.json();
    const models: Array<{
      name?: string;
      supportedGenerationMethods?: string[];
    }> = data?.models || [];

    const textModels = models
      .filter((m) => {
        const n = (m.name || "").toLowerCase();
        const methods = m.supportedGenerationMethods || [];
        return (
          methods.includes("generateContent") &&
          (n.includes("gemini") || n.includes("gemma")) &&
          !n.includes("embedding") &&
          !n.includes("imagen") &&
          !n.includes("image") &&
          !n.includes("tts") &&
          !n.includes("audio") &&
          !n.includes("vision") &&
          !n.includes("aqa")
        );
      })
      .map((m) => (m.name || "").replace(/^models\//, ""));

    textModels.sort((a, b) => {
      const score = (name: string) => {
        if (name.includes("3.8") && name.includes("lite")) return 1;
        if (name.includes("flash-lite")) return 2;
        if (name.includes("3.8-flash")) return 3;
        if (name.includes("3.5-flash")) return 4;
        if (name.includes("flash")) return 5;
        if (name.includes("gemma-3-27b")) return 6;
        if (name.includes("pro")) return 7;
        return 8;
      };
      return score(a) - score(b);
    });

    if (textModels.length > 0) {
      cachedAvailableModels = textModels;
    }
    return textModels;
  } catch (err: unknown) {
    if (err instanceof ChatServiceError) {
      throw err;
    }
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function callSingleGeminiModel(
  modelName: string,
  apiKey: string,
  query: string,
  timeoutMs: number
): Promise<{ answer: string; sources: ChatSource[] }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const isGemma = modelName.toLowerCase().startsWith("gemma");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const payload = isGemma
    ? {
        contents: [
          {
            role: "user",
            parts: [{ text: `${SYSTEM_INSTRUCTION}\n\nPertanyaan: ${query}` }],
          },
        ],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 1100,
        },
      }
    : {
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: query }],
          },
        ],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 1100,
        },
      };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    });

    const rawBody = await res.text();
    if (!res.ok) {
      throw new Error(
        `[${modelName}] ${parseErrorMessage(res.status, rawBody)}`
      );
    }

    const data = JSON.parse(rawBody);
    const parts: Array<{ text?: string; thought?: boolean }> =
      data?.candidates?.[0]?.content?.parts || [];
    const text =
      parts
        .filter((p) => !p.thought)
        .map((p) => p.text || "")
        .join("")
        .trim() ||
      parts
        .map((p) => p.text || "")
        .join("")
        .trim();

    if (!text) {
      throw new Error(`[${modelName}] Respons kosong.`);
    }

    const groundingChunks =
      data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const groundedSources: ChatSource[] = [];

    for (const chunk of groundingChunks) {
      if (chunk?.web?.uri && chunk?.web?.title) {
        let host = "Sumber Web";
        try {
          host = new URL(chunk.web.uri).hostname.replace(/^www\./, "");
        } catch {
          // ignore
        }
        groundedSources.push({
          title: chunk.web.title,
          url: chunk.web.uri,
          sourceName: host,
          snippet: `Referensi dari ${host}`,
        });
      }
    }

    return {
      answer: cleanGeminiText(text),
      sources: groundedSources,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendChatMessage(
  payload: ChatRequestPayload
): Promise<ChatResponsePayload> {
  const env = getServerEnv();
  const cleanKey = (env.GEMINI_API_KEY || "").trim();

  if (!cleanKey) {
    throw new ChatServiceError({
      code: "LLM_AUTH_ERROR",
      httpStatus: 503,
      retryable: false,
      internalMessage:
        "GEMINI_API_KEY belum dikonfigurasi pada environment server.",
    });
  }

  const discoveredModels = await getAvailableGeminiModels(
    cleanKey,
    env.LLM_TIMEOUT_MS
  );
  const candidateModels =
    discoveredModels.length > 0
      ? discoveredModels.slice(0, 4)
      : ["gemini-3.8-flash-lite", "gemini-3.8-flash", "gemma-3-27b-it"];

  try {
    const [result, internetSources] = await Promise.all([
      Promise.any(
        candidateModels.map((model) =>
          callSingleGeminiModel(
            model,
            cleanKey,
            payload.query,
            env.LLM_TIMEOUT_MS
          )
        )
      ),
      gatherInternetSources(payload.query),
    ]);

    const attachRefs = shouldAttachLivestockReferences(
      payload.query,
      result.answer
    );

    const mergedSources: ChatSource[] = [];
    if (attachRefs) {
      const allSources = [
        ...(result.sources || []),
        ...(internetSources || []),
      ];
      const seenUrls = new Set<string>();
      for (const src of allSources) {
        const key = src.url || src.title;
        if (!seenUrls.has(key)) {
          seenUrls.add(key);
          mergedSources.push(src);
        }
        if (mergedSources.length >= 3) break;
      }
    }

    return {
      answer: result.answer,
      conversation_id: payload.conversation_id || `conv-${Date.now()}`,
      message_id: `msg-${Date.now()}`,
      sources: mergedSources,
    };
  } catch (err: unknown) {
    throw classifyLlmError(err, "gemini.generateContent");
  }
}
