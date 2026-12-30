import type { UserRole } from "@/types";

export interface MockUserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: "Aktif" | "Nonaktif";
  joinedAt: string;
  phone: string;
}

export const MOCK_USERS: MockUserRecord[] = [
  {
    id: "u-1",
    name: "Administrator Demo",
    email: "admin@demo.local",
    role: "ADMIN",
    status: "Aktif",
    joinedAt: "12 Jan 2024",
    phone: "081234567890",
  },
  {
    id: "u-2",
    name: "Budi Santoso (Peternak Layer)",
    email: "user@demo.local",
    role: "USER",
    status: "Aktif",
    joinedAt: "05 Feb 2024",
    phone: "081398765432",
  },
];
