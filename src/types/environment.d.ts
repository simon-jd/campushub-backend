export {};

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      readonly PORT?: string;
      readonly MONGODB_URI?: string;
      readonly MONGODB_DB_NAME?: string;
      readonly JWT_SECRET?: string;
      readonly JWT_TTL_SECONDS?: string;
      readonly DEMO_USER_PASSWORD?: string;
    }
  }
}
