export const port = process.env.SERVICE_PORT;
if (!port) {
  throw new Error("SERVICE_PORT is required");
}

export const host = process.env.SERVICE_HOST ?? "127.0.0.1";
