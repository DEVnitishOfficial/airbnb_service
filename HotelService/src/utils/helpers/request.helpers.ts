import { AsyncLocalStorage } from "async_hooks";

type AsyncLocalStorageType = {
  correlationId: string;
};

// Holds the current request's (or job's) correlation id for everything it calls
export const asyncLocalStorage = new AsyncLocalStorage<AsyncLocalStorageType>();

/** The correlation id of the request or job being handled; undefined outside one. */
export const getCorrelationId = (): string | undefined =>
  asyncLocalStorage.getStore()?.correlationId;
