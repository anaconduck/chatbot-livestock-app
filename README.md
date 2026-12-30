# TanyaTernak — Platform Riset, Edukasi & Asisten AI Peternakan (ChickAI)

**TanyaTernak** adalah platform digital edukasi, repositori riset, dan asisten konsultasi AI (**ChickAI Assistant**) untuk peternakan unggas dan ternak modern. Platform ini dikembangkan dalam kerangka Program HIBAH Fakultas Peternakan Universitas Brawijaya (FAPET UB) untuk mendukung hilirisasi riset ilmiah dan peningkatan produktivitas agribisnis peternakan nasional.

---

## Fitur Utama

1. **Beranda & Edukasi Peternakan (`/`)**
   - Informasi pilar riset peternakan: formulasi nutrisi & pakan, biosekuriti 3 zona, manajemen mikroklimat kandang *closed-house*, dan *smart farming*.

2. **Riset & Edukasi (`/riset`)**
   - Katalog **Fun Facts** peternakan dan **Jurnal Ilmiah** dengan filter kategori & pencarian.
   - Tampilan kartu responsif dengan tombol *Selengkapnya / Sembunyikan* dan tautan langsung ke publikasi ilmiah terkait.

3. **Tentang Kami (`/about`)**
   - Visi & misi hilirisasi teknologi peternakan serta profil tim peneliti dan pakar Fakultas Peternakan Universitas Brawijaya.

4. **Asisten Cerdas ChickAI (`/chat` & Floating Chatbot)**
   - Ditenagai **Google Gemini API** (dengan *parallel model fallback* untuk respons cepat dan stabil) disertai lampiran **referensi jurnal ilmiah otomatis** (OpenAlex, Wikipedia Indonesia, JIIP Fapet UB, JINTP IPB, FAO, Ditjen PKH Kementan, dan Merck Veterinary Manual).
   - **6 Guardrail Keselamatan Peternakan**:
     - Akurasi ilmiah & anti-halusinasi.
     - **Peringatan Darurat & Zoonosis** (dugaan Antraks, kematian mendadak, larangan potong/konsumsi bangkai, arahan lapor Dokter Hewan/Puskeswan).
     - **Larangan dosis obat keras/suntik** (`ml`/`cc`/`mg`).
     - **Klarifikasi gejala ambigu** (2–3 pertanyaan lanjutan + pertolongan pertama aman).
     - **Kejujuran data *real-time*** (tidak menebak harga pasar harian).
     - **Penolakan sopan topik di luar peternakan** (*out-of-scope*).
   - **Floating Chatbot** dengan mode *maximize/minimize*, kuota gratis **7x chat tanpa login** (reset per 24 jam, tidak terpotong bila terjadi error koneksi), tombol **"Coba Lagi"** saat gangguan jaringan, serta tombol feedback **Jempol Atas / Jempol Bawah**.

5. **Sistem Autentikasi & Profil Pengguna (`/login`, `/register`, `/forgot-password`, `/profile`, `/dashboard`)**
   - Autentikasi berbasis **Supabase Auth** (Email & Password serta **Google OAuth**).
   - Akses chat tanpa batas kuota dan dashboard peternak setelah login.

6. **Panel Pengelola / Admin (`/admin`)**
   - **Analitik Platform (`/admin`)**: ringkasan kunjungan dan statistik konten.
   - **Manajemen Konten Riset & Edukasi (`/admin/documents`)**: tambah, lihat, dan hapus konten *Fun Fact* maupun *Jurnal Ilmiah*.
   - **Manajemen Pengguna (`/admin/users`)**: pengelolaan daftar pengguna dan peran (`USER` / `ADMIN`).

---

## Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript 5
- **Styling**: Tailwind CSS v4, Lucide React
- **Database & Auth**: Supabase (PostgreSQL, Row-Level Security, Supabase Auth & Google OAuth)
- **AI Engine**: Google Gemini API (`generativelanguage.googleapis.com`)
- **Validasi & Keamanan**: Zod, API Rate Limiter, Role-Based Access Control (RBAC)
- **Testing & Analytics**: Vitest, Vercel Analytics

---

## Panduan Menjalankan Aplikasi

### 1. Instal Dependensi
```bash
npm install
```

### 2. Konfigurasi Lingkungan (`.env.local`)
Salin file `.env.example` menjadi `.env.local`:
```bash
cp .env.example .env.local
```

Isi variabel lingkungan yang diperlukan:
```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_APP_NAME="TanyaTernak"
NEXT_PUBLIC_DEMO_MODE=false

# Supabase (Database & Autentikasi)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Google Gemini API (https://aistudio.google.com/apikey)
GEMINI_API_KEY=your-gemini-api-key

# Opsional: Batas timeout pemanggilan Gemini API dalam ms (Default: 18000)
LLM_TIMEOUT_MS=18000
```

### 3. Setup Database Supabase
Jalankan skema awal di **Supabase SQL Editor** menggunakan file:
- `supabase/migrations/20260930_initial_schema.sql`

### 4. Menjalankan Server Pengembangan
```bash
npm run dev
```
Buka peramban di [http://localhost:3000](http://localhost:3000).

### 5. Pengujian & Build Produksi
```bash
npm test
npm run lint
npm run build
```

---

## Struktur Direktori Singkat

```text
src/
├── app/
│   ├── (auth)/          # Halaman login, register, forgot & reset password
│   ├── (public)/        # Halaman tentang kami (/about) & riset edukasi (/riset)
│   ├── (user)/          # Dashboard pengguna (/dashboard), profil, & ruang chat (/chat)
│   ├── admin/           # Panel pengelola (statistik, dokumen, pengguna)
│   └── api/             # Route handlers (chat, feedback, documents, admin, track-view)
├── components/          # Komponen UI (FloatingChatbot, Navbar, Footer, Toast, dll.)
├── lib/                 # Integrasi Gemini AI, error handling, auth context, Supabase, rate limiter
├── server/              # Layer authorization, repository, dan service
└── types/               # Definisi tipe TypeScript
supabase/
└── migrations/          # Skema database & RLS policy Supabase
tests/
└── unit/                # Unit test Vitest (keamanan, validasi, rate limiter, guardrail AI)
```

---

## Lisensi & Penghargaan

Aplikasi ini dikembangkan di bawah naungan **Program HIBAH Fakultas Peternakan Universitas Brawijaya (FAPET UB)** untuk kemajuan teknologi, edukasi, dan agribisnis peternakan nasional.
