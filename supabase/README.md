# TanyaTernak — Panduan Setup Database & Auth Supabase

Panduan singkat untuk menghubungkan **TanyaTernak** dengan proyek Supabase (PostgreSQL + Row-Level Security + Supabase Auth).

---

## 1. Setup Awal di Supabase Dashboard

1. Buat proyek baru di [https://supabase.com](https://supabase.com).
2. Buka menu **SQL Editor** di dashboard Supabase.
3. Salin dan jalankan seluruh isi file [`supabase/migrations/20260930_initial_schema.sql`](./migrations/20260930_initial_schema.sql) untuk membuat tabel `profiles`, `conversations`, `messages`, `documents`, trigger profil otomatis, serta *Row-Level Security (RLS)* policy.
4. Buka **Project Settings → API** lalu salin kunci berikut ke `.env.local` (lokal) dan **Vercel → Environment Variables** (produksi):
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Anon / Publishable Key** → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Service Role Key** → `SUPABASE_SERVICE_ROLE_KEY`

---

## 2. Konfigurasi Autentikasi & Google OAuth (Opsional)

1. Buka **Authentication → URL Configuration**:
   - **Site URL**: isi URL aplikasi (misal `http://localhost:3000` untuk lokal atau domain Vercel Anda untuk produksi).
   - **Redirect URLs**: tambahkan `http://localhost:3000/auth/callback` dan `https://<domain-anda>/auth/callback`.
2. Jika ingin mengaktifkan login Google:
   - Buka **Authentication → Providers → Google**, masukkan **Client ID** dan **Client Secret** dari Google Cloud Console.
   - Pastikan Authorized Redirect URI di Google Cloud Console mengarah ke `https://<project-ref>.supabase.co/auth/v1/callback`.

---

## 3. Mengangkat Akun Menjadi Administrator (`ADMIN`)

Demi keamanan, seluruh pendaftaran publik otomatis mendapatkan `role = 'USER'`. Untuk menjadikan akun tertentu sebagai `ADMIN`, jalankan query berikut di **SQL Editor**:

```sql
-- Ganti dengan email akun yang sudah terdaftar
UPDATE public.profiles
SET role = 'ADMIN'
WHERE email = 'admin@domainanda.com';
```

Setelah login sebagai `ADMIN`, pengelolaan konten **Fun Facts** dan **Jurnal Ilmiah** dapat dilakukan langsung melalui halaman `/admin/documents`, dan pengelolaan pengguna di `/admin/users`.

---

## 4. Mode Demo Lokal (Tanpa Supabase)

Untuk pengembangan atau pratinjau UI tanpa kredensial Supabase, atur di `.env.local`:

```env
NEXT_PUBLIC_DEMO_MODE=true
```

Akun simulasi yang aktif pada mode demo:
- **User Demo**: `user@demo.local` (kata sandi bebas)
- **Admin Demo**: `admin@demo.local` (kata sandi bebas)
