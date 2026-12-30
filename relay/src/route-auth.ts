import { equal, hash } from "./security";
import type { Device, Env } from "./types";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const policies = {
  "GET /health": "public",
  "GET /health?details=1": "bot",
  "POST /register": "register",
  "POST /tasks/webhook": "signed",
  "GET /tasks": "either",
  "POST /tasks": "either",
  "POST /tasks/sync": "either",
  "GET /tasks/operations/:id": "either",
  "GET /tasks/:id": "either",
  "PATCH /tasks/:id": "either",
  "DELETE /tasks/:id": "either",
  "POST /tasks/:id/send": "handoff",
  "POST /tasks/:id/move": "either",
  "POST /tasks/:id/areas": "either",
  "POST /tasks/:id/close": "either",
  "POST /tasks/:id/reopen": "either",
  "POST /tasks/:id/edit": "either",
  "GET /conversations/:id": "either",
  "GET /conversations": "device",
  "POST /messages": "device",
  "POST /messages/ack": "bot",
  "POST /messages/reply": "bot",
  "GET /state": "either",
  "POST /state": "bot",
  "GET /widgets": "either",
  "POST /widget": "bot",
  "DELETE /widgets/:id": "bot",
  "POST /widgets/live": "device",
  "GET /widgets/live": "bot",
  "POST /feedback": "device",
  "POST /action": "device",
  "GET /actions": "bot",
  "GET /pages": "either",
  "GET /pages/:id": "either",
  "POST /pages": "bot",
  "DELETE /pages/:id": "bot",
  "POST /pairings": "bot",
  "DELETE /devices/:id": "bot",
  "GET /devices": "bot",
  "POST /notify": "notify",
  "POST /activity": "bot",
  "GET /deliveries": "bot",
} as const;

function policyFor(method: string, url: URL) {
  let path = url.pathname;
  if (path === "/health" && url.searchParams.get("details") === "1") path += "?details=1";
  else if (/^\/tasks\/operations\/[a-f0-9-]+$/i.test(path)) path = "/tasks/operations/:id";
  else if (/^\/tasks\/\d+(\/|$)/.test(path)) path = path.replace(/^\/tasks\/\d+/, "/tasks/:id");
  else if (/^\/(pages|devices|conversations|widgets)\/[^/]+$/.test(path) &&
    !(path === "/widgets/live" && method !== "DELETE")) path = path.replace(/[^/]+$/, ":id");
  return policies[`${method} ${path}` as keyof typeof policies];
}

export async function authenticateDevice(req: Request, env: Env) {
  const id = req.headers.get("x-device-id");
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!id || !token) throw new HttpError(401, "Unauthorized");
  const row = await env.DB.prepare("SELECT * FROM devices WHERE id=?").bind(id).first<Device>();
  if (!row || !(await equal(await hash(token), row.secret_hash))) throw new HttpError(401, "Unauthorized");
  return row;
}

export async function authorize(req: Request, env: Env): Promise<{ principal: string; device?: Device }> {
  const policy = policyFor(req.method, new URL(req.url));
  const header = req.headers.get("authorization") ?? "";
  if (env.NOTIFY_TOKEN && await equal(header, `Bearer ${env.NOTIFY_TOKEN}`)) {
    if (policy !== "notify") throw new HttpError(401, "Unauthorized");
    return { principal: "notify" };
  }
  if (!policy) throw new HttpError(404, "Not found");
  // The webhook verifies the raw body HMAC. Enrollment consumes a single-use code.
  if (policy === "public" || policy === "signed" || (policy === "register" && !header))
    return { principal: policy };
  if (env.BOT_TOKEN && await equal(header, `Bearer ${env.BOT_TOKEN}`)) {
    if (policy === "bot" || policy === "either" || policy === "notify") return { principal: "bot" };
    if (policy === "handoff")
      throw new HttpError(403, "Send from a paired device");
    throw new HttpError(401, "Unauthorized");
  }
  if (policy === "bot" || policy === "notify") throw new HttpError(401, "Unauthorized");
  const device = await authenticateDevice(req, env);
  return { principal: device.id, device };
}
