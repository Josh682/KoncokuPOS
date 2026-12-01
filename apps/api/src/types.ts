import type { INotificationProvider } from './providers/notification';
import type { UserRole } from '@koncoku/shared';

export interface Env {
  DB: D1Database;
  BUCKET?: R2Bucket;
  R2_PUBLIC_BASE_URL?: string;
  SYSTEM_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_OWNER_CHAT_ID?: string;
  WA_GATEWAY_URL?: string;
  WA_API_KEY?: string;
  NOTIFICATION_PROVIDER?: 'telegram' | 'mock';
  NOTIFICATION_PROVIDER_INSTANCE?: INotificationProvider;
  NODE_ENV?: string;
  PUBLIC_APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST?: string;
}

export interface AuthUser {
  id: string;
  username?: string;
  name: string;
  role: UserRole;
  attendance_id?: string;
  token_version?: number;
}

export interface AppVariables {
  user?: AuthUser;
  notificationProvider?: INotificationProvider;
}

export type AppContext = {
  Bindings: Env;
  Variables: AppVariables;
};
