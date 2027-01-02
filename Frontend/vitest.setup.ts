import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// "server-only" throws outside a React Server Components build; in unit tests
// the server modules are imported directly.
vi.mock("server-only", () => ({}));

// Without Vitest globals, Testing Library can't register its own cleanup
afterEach(cleanup);
