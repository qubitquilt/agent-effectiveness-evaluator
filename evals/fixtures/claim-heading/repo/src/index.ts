import os from "node:os";
import path from "node:path";

export const retries = process.env.SERVICE_RETRIES ?? "3";
export const timeout = process.env.SERVICE_TIMEOUT ?? "30";
export const serviceHome =
  process.env.SERVICE_HOME ?? path.join(os.homedir(), ".service");
export const ambiguousMode = process.env.SERVICE_AMBIGUOUS ?? "1";
export const serviceHost = process.env.SERVICE_HOST ?? "127.0.0.1";
