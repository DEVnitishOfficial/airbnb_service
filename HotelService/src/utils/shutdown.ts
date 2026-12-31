import type { Server } from "http";

// How long a stop may take before the process exits anyway. Shorter than the
// container's stop_grace_period (15s), so Docker never has to SIGKILL it.
export const SHUTDOWN_TIMEOUT_MS = 10_000;

export type ShutdownStep = {
  name: string;
  run: () => unknown;
};

type Log = {
  info: (message: string) => void;
  error: (message: string) => void;
};

// The JSON log format prints an Error as {}, so its text goes in the message
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// How often a draining server drops connections that have gone idle
const IDLE_SWEEP_MS = 100;

/**
 * Stops accepting connections and resolves once every request in progress has
 * had its response. close() drops only the connections idle right now; a
 * keep-alive connection busy at that moment would stay open for more requests
 * after its response. So requests that still arrive are answered with
 * Connection: close, and connections are dropped as soon as they go idle.
 */
export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    const sweep = setInterval(() => server.closeIdleConnections(), IDLE_SWEEP_MS);
    sweep.unref();
    server.on("request", (_req, res) => {
      res.setHeader("Connection", "close");
    });
    server.close((error) => {
      clearInterval(sweep);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

/**
 * Drains the HTTP server, then runs each step in order: stop producing work,
 * finish the work already started, close the connections that work needs.
 * A failed step does not skip the ones after it; every failure is returned,
 * named after its step.
 */
export async function shutdown(
  server: Server | undefined,
  steps: ShutdownStep[],
): Promise<Error[]> {
  const errors: Error[] = [];
  const attempt = async (name: string, run: () => unknown) => {
    try {
      await run();
    } catch (error) {
      errors.push(new Error(`${name}: ${describeError(error)}`));
    }
  };

  // No server yet when the stop arrives during startup
  if (server) {
    await attempt("http server", () => closeServer(server));
  }
  for (const step of steps) {
    await attempt(step.name, step.run);
  }
  return errors;
}

type SignalSource = {
  on(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown;
};

type StopOptions = {
  log: Log;
  timeoutMs?: number;
  exit?: (code: number) => void;
  signals?: SignalSource;
};

/**
 * On the first SIGTERM or SIGINT, runs `stop` and exits 0 if it reported no
 * errors, 1 otherwise. If it takes longer than the timeout, or a second signal
 * arrives, the process exits 1 at once.
 */
export function onStopSignal(stop: () => Promise<Error[]>, options: StopOptions): void {
  const {
    log,
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
    exit = (code) => process.exit(code),
    signals = process,
  } = options;
  let stopping = false;

  const handle = (signal: NodeJS.Signals) => {
    if (stopping) {
      log.error(`${signal} received again, exiting without finishing the shutdown`);
      exit(1);
      return;
    }
    stopping = true;
    log.info(`${signal} received, shutting down`);

    const timer = setTimeout(() => {
      log.error(`Shutdown did not finish within ${timeoutMs}ms, exiting`);
      exit(1);
    }, timeoutMs);
    // Not unref'd: if the steps stall with nothing else keeping Node alive,
    // the deadline must still fire and exit 1, not let the process exit 0.

    stop().then(
      (errors) => {
        clearTimeout(timer);
        for (const error of errors) {
          log.error(`Shutdown step failed: ${error.message}`);
        }
        if (errors.length === 0) {
          log.info("Shutdown complete");
        }
        exit(errors.length === 0 ? 0 : 1);
      },
      (error: unknown) => {
        clearTimeout(timer);
        log.error(`Shutdown failed: ${describeError(error)}`);
        exit(1);
      },
    );
  };

  signals.on("SIGTERM", handle);
  signals.on("SIGINT", handle);
}

/**
 * Wraps a job so a stop can wait for the runs in progress, e.g. a cron
 * callback: stopping the schedule does not wait for a run that already started.
 * It also does not cancel a tick already due (node-cron delivers it on a later
 * timer), so once drain() is called, run() starts nothing.
 */
export function trackRuns<T>(job: () => Promise<T>) {
  const inProgress = new Set<Promise<T>>();
  let draining = false;
  return {
    run: async (): Promise<T | undefined> => {
      if (draining) {
        return undefined;
      }
      const current = job();
      inProgress.add(current);
      try {
        return await current;
      } finally {
        inProgress.delete(current);
      }
    },
    // Refuses new runs, then waits for the ones in progress, even failing ones
    drain: async (): Promise<void> => {
      draining = true;
      await Promise.allSettled([...inProgress]);
    },
  };
}
