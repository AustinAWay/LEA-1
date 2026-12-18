import { AsyncLocalStorage } from "node:async_hooks";

export type ContentLanguage = "en" | "es";

const language = new AsyncLocalStorage<ContentLanguage>();

export function withContentLanguage<T>(choice: ContentLanguage, work: () => T): T {
  return language.run(choice, work);
}

export function inSpanish(): boolean {
  return language.getStore() === "es";
}
