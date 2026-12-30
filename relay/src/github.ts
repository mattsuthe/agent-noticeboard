import { z } from "zod";
import type { Env } from "./types";

export class TaskError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const base64url = (data: string) => btoa(data).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

async function api(path: string, credential: string, method: string, data?: unknown) {
  // Workers supports manual/follow. Never forward authorization through redirects.
  const response = await fetch("https://api.github.com" + path, {
    method, redirect: "manual", signal: AbortSignal.timeout(10000),
    headers: {
      authorization: "Bearer " + credential, "user-agent": "Agent-Noticeboard",
      accept: "application/vnd.github+json", "content-type": "application/json",
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(() => { throw new TaskError(502, "GitHub unavailable"); });
  if (!response.ok) throw new TaskError(502, "GitHub returned HTTP " + response.status);
  return response;
}

export async function github(env: Env) {
  let credential = env.GITHUB_TOKEN;
  if (!credential) {
    const { GITHUB_APP_ID: app, GITHUB_INSTALLATION_ID: installation, GITHUB_PRIVATE_KEY: pem } = env;
    if (!app || !installation || !/^\d+$/.test(installation) || !pem)
      throw new TaskError(503, "Configure GitHub credentials");
    const bytes = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", bytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const now = Math.floor(Date.now() / 1000);
    const input = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
      base64url(JSON.stringify({ iss: app, iat: now - 60, exp: now + 540 }));
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input));
    const jwt = input + "." + base64url(String.fromCharCode(...new Uint8Array(signature)));
    const response = await api("/app/installations/" + installation + "/access_tokens", jwt, "POST");
    credential = z.object({ token: z.string().min(1) }).parse(await response.json()).token;
  }
  return (source: string, suffix = "", method = "GET", data?: unknown) =>
    api("/repos/" + source + "/issues" + suffix, credential, method, data);
}
