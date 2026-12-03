import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import net from "node:net";

/**
 * A private OpenCode server, rooted in one directory.
 *
 * The CLI has a background service that outlives a command. A run that does
 * not own its server attaches to whatever service happens to be running, and
 * the agent then works in the wrong directory. The flakiness is silent: the
 * run succeeds and records the wrong repository.
 *
 * Owning the server removes the dependency on the machine's state.
 */
export class OpenCodeServer {
  private child: ChildProcess | null = null;
  private port = 0;

  private constructor(
    readonly binary: string,
    readonly cwd: string,
    readonly env: NodeJS.ProcessEnv,
    /** The password the client uses to reach this server. */
    readonly password: string,
  ) {}

  /** Start a server for one directory and wait until it answers. */
  static async start(
    binary: string,
    cwd: string,
    env: NodeJS.ProcessEnv,
    timeoutMs = 60_000,
  ): Promise<OpenCodeServer> {
    // A private server asks for a password, and the client needs the same one.
    // The password is generated here, used for one server, and never written
    // down.
    const password = crypto.randomBytes(24).toString("hex");
    const server = new OpenCodeServer(binary, cwd, env, password);
    server.port = await freePort();
    server.child = spawn(binary, ["serve", "--port", String(server.port)], {
      cwd,
      env: { ...env, OPENCODE_PASSWORD: password },
      stdio: "ignore",
    });
    await server.waitUntilReady(timeoutMs);
    return server;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** The environment a client needs to reach this server. */
  get clientEnv(): NodeJS.ProcessEnv {
    return { ...this.env, OPENCODE_PASSWORD: this.password };
  }

  stop(): void {
    this.child?.kill("SIGTERM");
    this.child = null;
  }

  private async waitUntilReady(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await portAnswers(this.port)) return;
      await delay(250);
    }
    throw new Error(`the OpenCode server did not answer on port ${this.port}`);
  }
}

async function portAnswers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const finish = (answer: boolean): void => {
      socket.destroy();
      resolve(answer);
    };
    socket.setTimeout(1000);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

/** A port nothing is listening on. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port =
        typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
