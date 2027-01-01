import express from "express";
import logger from "../config/logger.config";

// How long one dependency check may take before it counts as failed
export const READY_CHECK_TIMEOUT_MS = 2000;

export type ReadyCheck = {
  name: string;
  run: () => Promise<unknown>;
};

function withTimeout(run: () => Promise<unknown>, ms: number): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms}ms`)), ms);
  });
  return Promise.race([run(), timeout]).finally(() => clearTimeout(timer));
}

/**
 * GET /health: the process is up (liveness; no dependency is touched, so a
 * database outage does not get the container restarted).
 * GET /ready: every dependency answers (readiness; 503 otherwise, so traffic
 * and `docker compose up --wait` wait for it). The body names each check.
 * Mount it before the internal-token check: orchestrators call it without one,
 * and the gateway does not forward these paths.
 */
export function healthRouter(checks: ReadyCheck[], timeoutMs = READY_CHECK_TIMEOUT_MS) {
  const router = express.Router();

  router.get("/health", (_req, res) => {
    res.status(200).json({ success: true, status: "ok" });
  });

  router.get("/ready", async (_req, res) => {
    const results = await Promise.all(
      checks.map(async (check) => {
        try {
          await withTimeout(check.run, timeoutMs);
          return [check.name, "ok"] as const;
        } catch (error) {
          // The reason goes to the log, not to whoever asks
          const reason = error instanceof Error ? error.message : String(error);
          logger.error(`Readiness check ${check.name} failed: ${reason}`);
          return [check.name, "failed"] as const;
        }
      }),
    );
    const ready = results.every(([, status]) => status === "ok");
    res.status(ready ? 200 : 503).json({ success: ready, checks: Object.fromEntries(results) });
  });

  return router;
}
