export type UserRole = "USER" | "ADMIN";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  avatar_url?: string | null;
  phone?: string | null;
  created_at: string;
  updated_at: string;
}

export type ContentType = "FUN_FACT" | "JURNAL";

export interface KnowledgeDocument {
  id: string;
  content_type: ContentType;
  title: string;
  category: string;
  description: string;
  author?: string | null;
  source_url?: string | null;
  image_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Conversation {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  last_message?: string;
}

export type FeedbackValue = "up" | "down";

export type ChatErrorCode =
  | "SUPABASE_ERROR"
  | "LLM_RATE_LIMIT"
  | "LLM_TIMEOUT"
  | "LLM_AUTH_ERROR"
  | "VALIDATION_ERROR"
  | "UNKNOWN_ERROR";

export interface ChatSource {
  title: string;
  author?: string;
  year?: number;
  page?: number | string;
  snippet?: string;
  url?: string;
  sourceName?: string;
  category?: string;
  similarity?: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  sources?: ChatSource[];
  created_at: string;
  logId?: string | null;
  userQuery?: string;
  isError?: boolean;
  retryQuery?: string;
  feedback?: FeedbackValue | null;
}

export interface AuthSession {
  user: {
    id: string;
    email: string;
    role: UserRole;
    full_name: string;
    avatar_url?: string | null;
    phone?: string | null;
  } | null;
  isDemo: boolean;
  isLoading: boolean;
}
