import { EventEmitter } from "events";
import http from "http";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onStopSignal, shutdown, trackRuns } from "./shutdown";

const servers: http.Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

// A server whose /slow request stays open until the test releases it
async function startServer() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => (markStarted = resolve));

  const server = http.createServer(async (req, res) => {
    if (req.url === "/slow") {
      markStarted();
      await released;
    }
    res.end("done");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, port, release, started };
}

function get(port: number, path: string, agent: http.Agent | false = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path, agent }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve(body));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("request timed out")));
  });
}

const silentLog = { info: vi.fn(), error: vi.fn() };

describe("shutdown", () => {
  it("lets a request in progress finish, refuses new ones, then runs the steps in order", async () => {
    const { server, port, release, started } = await startServer();
    const inFlight = get(port, "/slow");
    await started;

    const order: string[] = [];
    const stopping = shutdown(server, [
      { name: "worker", run: async () => void order.push("worker") },
      { name: "database", run: async () => void order.push("database") },
    ]);

    await expect(get(port, "/")).rejects.toThrow(/ECONNREFUSED/);
    expect(order).toEqual([]); // nothing closes while a request still runs

    release();
    await expect(inFlight).resolves.toBe("done");
    await expect(stopping).resolves.toEqual([]);
    expect(order).toEqual(["worker", "database"]);
  });

  it("closes a keep-alive connection that was busy when shutdown began", async () => {
    const { server, port, release, started } = await startServer();
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      const inFlight = get(port, "/slow", agent);
      await started;

      const stopping = shutdown(server, []).then(() => "stopped");
      release();
      await expect(inFlight).resolves.toBe("done");

      // Without the drain, the connection stays open until the 5s keep-alive timeout
      const timedOut = new Promise((resolve) => setTimeout(() => resolve("still open"), 2000));
      await expect(Promise.race([stopping, timedOut])).resolves.toBe("stopped");
    } finally {
      agent.destroy();
    }
  });

  it("runs the steps when the stop arrives before the server exists", async () => {
    const ran: string[] = [];
    const errors = await shutdown(undefined, [
      { name: "worker", run: async () => void ran.push("worker") },
    ]);
    expect(errors).toEqual([]);
    expect(ran).toEqual(["worker"]);
  });

  it("runs every step even when one fails, and names the failed step", async () => {
    const { server } = await startServer();
    const ran: string[] = [];

    const errors = await shutdown(server, [
      {
        name: "worker",
        run: () => {
          throw new Error("boom");
        },
      },
      { name: "database", run: async () => void ran.push("database") },
    ]);

    expect(ran).toEqual(["database"]);
    expect(errors.map((e) => e.message)).toEqual(["worker: boom"]);
  });
});

describe("onStopSignal", () => {
  it("stops once on SIGTERM and exits 0 when every step succeeded", async () => {
    const signals = new EventEmitter();
    const exit = vi.fn();
    const stop = vi.fn(async () => []);
    onStopSignal(stop, { log: silentLog, exit, signals });

    signals.emit("SIGTERM", "SIGTERM");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("exits 1 when a step failed", async () => {
    const signals = new EventEmitter();
    const exit = vi.fn();
    onStopSignal(async () => [new Error("database: boom")], { log: silentLog, exit, signals });

    signals.emit("SIGINT", "SIGINT");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });

  it("exits 1 at once on a second signal, without stopping twice", () => {
    const signals = new EventEmitter();
    const exit = vi.fn();
    const stop = vi.fn(() => new Promise<Error[]>(() => {})); // never finishes
    onStopSignal(stop, { log: silentLog, exit, signals });

    signals.emit("SIGTERM", "SIGTERM");
    expect(exit).not.toHaveBeenCalled();
    signals.emit("SIGTERM", "SIGTERM");
    expect(exit).toHaveBeenCalledWith(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("exits 1 when the shutdown takes longer than the timeout", async () => {
    vi.useFakeTimers();
    try {
      const signals = new EventEmitter();
      const exit = vi.fn();
      onStopSignal(() => new Promise<Error[]>(() => {}), {
        log: silentLog,
        exit,
        signals,
        timeoutMs: 1000,
      });

      signals.emit("SIGTERM", "SIGTERM");
      vi.advanceTimersByTime(999);
      expect(exit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("trackRuns", () => {
  it("drain waits for the run in progress, including one that fails", async () => {
    let finish!: () => void;
    const job = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          finish = () => reject(new Error("run failed"));
        }),
    );
    const runs = trackRuns(job);

    const running = runs.run().catch(() => "failed");
    let idle = false;
    const waiting = runs.drain().then(() => (idle = true));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(idle).toBe(false);

    finish();
    await waiting;
    expect(idle).toBe(true);
    await expect(running).resolves.toBe("failed");
  });

  it("drain resolves at once when nothing is running", async () => {
    await expect(trackRuns(async () => 1).drain()).resolves.toBeUndefined();
  });

  it("starts no run once drain was called", async () => {
    const job = vi.fn(async () => 1);
    const runs = trackRuns(job);

    await runs.drain();

    await expect(runs.run()).resolves.toBeUndefined();
    expect(job).not.toHaveBeenCalled();
  });
});
