import "server-only";
import net from "node:net";
import { scannerConfig, type ScannerConfig } from "@/lib/runtime-config";
import { appEnv } from "./env";

export type ScanVerdict = { verdict: "clean" } | { verdict: "infected"; signature: string };

/** The scanner could not give a verdict (unreachable, timeout, protocol or size error). */
export class ScannerError extends Error {
  constructor(public reason: string) {
    super(`Malware scanner unavailable: ${reason}`);
    this.name = "ScannerError";
  }
}

/** The industry-standard harmless test string every anti-virus engine reports. */
export const EICAR =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

export function currentScanner(): ScannerConfig {
  return scannerConfig(process.env, appEnv);
}

export async function scanBuffer(buf: Uint8Array, cfg: ScannerConfig = currentScanner()): Promise<ScanVerdict> {
  if (cfg.kind === "stub") return stubScan(buf);
  return clamdScan(buf, cfg);
}

/**
 * Development and test stand-in: reports the EICAR test string as infected and
 * everything else as clean. It is refused in production by the configuration check.
 */
function stubScan(buf: Uint8Array): ScanVerdict {
  return Buffer.from(buf).includes(EICAR) ? { verdict: "infected", signature: "Eicar-Test-Signature (stub)" } : { verdict: "clean" };
}

/**
 * ClamAV daemon INSTREAM protocol: "zINSTREAM\0", then chunks prefixed with a
 * 4-byte big-endian length, then a zero-length chunk. The reply is
 * "stream: OK", "stream: <signature> FOUND" or "<message> ERROR".
 */
function clamdScan(buf: Uint8Array, cfg: Extract<ScannerConfig, { kind: "clamd" }>): Promise<ScanVerdict> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: cfg.host, port: cfg.port });
    let reply = "";
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      fn();
    };
    socket.setTimeout(cfg.timeoutMs, () => done(() => reject(new ScannerError("timeout"))));
    socket.on("error", (e: NodeJS.ErrnoException) => done(() => reject(new ScannerError(e.code ?? "connection error"))));
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const CHUNK = 64 * 1024;
      for (let i = 0; i < buf.length; i += CHUNK) {
        const part = buf.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length);
        socket.write(len);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4)); // end of stream
    });
    socket.on("data", (d) => {
      reply += d.toString("utf8");
      if (reply.includes("\0") || reply.includes("\n")) finish();
    });
    socket.on("end", () => finish());
    function finish() {
      const text = reply.replace(/[\0\n]+$/g, "").trim();
      if (!text) return done(() => reject(new ScannerError("empty reply")));
      if (/^stream: OK$/.test(text)) return done(() => resolve({ verdict: "clean" }));
      const found = /^stream: (.+) FOUND$/.exec(text);
      if (found) return done(() => resolve({ verdict: "infected", signature: found[1].slice(0, 120) }));
      done(() => reject(new ScannerError(text.endsWith("ERROR") ? text.slice(0, 80) : "unexpected reply")));
    }
  });
}
