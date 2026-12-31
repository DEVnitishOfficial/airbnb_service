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

/**
 * Stops accepting connections and resolves once every request in progress has
 * had its response. Idle keep-alive connections are closed right away.
 */
export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

/**
 * Drains the HTTP server, then runs each step in order: stop producing work,
 * finish the work already started, close the connections that work needs.
 * A failed step does not skip the ones after it; every failure is returned,
 * named after its step.
 */
export async function shutdown(server: Server, steps: ShutdownStep[]): Promise<Error[]> {
  const errors: Error[] = [];
  const attempt = async (name: string, run: () => unknown) => {
    try {
      await run();
    } catch (error) {
      errors.push(new Error(`${name}: ${describeError(error)}`));
    }
  };

  await attempt("http server", () => closeServer(server));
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
    timer.unref();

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
 * Wraps a job so the caller can wait for the runs in progress, e.g. a cron
 * callback: stopping the schedule does not wait for a run that already started.
 */
export function trackRuns<T>(job: () => Promise<T>) {
  const inProgress = new Set<Promise<T>>();
  return {
    run: async (): Promise<T> => {
      const current = job();
      inProgress.add(current);
      try {
        return await current;
      } finally {
        inProgress.delete(current);
      }
    },
    idle: async (): Promise<void> => {
      await Promise.allSettled([...inProgress]);
    },
  };
}
