import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER_EMAIL = "pusoai001@gmail.com";
const PROVIDER = "google_gemini";
const ALLOWED_ORIGINS = new Set([
  "https://pusoai.online",
  "https://www.pusoai.online",
  "https://akashlalung4097-rgb.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function getSecretKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === "string") return parsed;
      if (parsed?.default) return String(parsed.default);
      const first = Object.values(parsed ?? {}).find((v) => typeof v === "string");
      if (first) return String(first);
    } catch { /* legacy names below */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function encryptKey(value: string): Promise<{ ciphertext: string; iv: string }> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (secret.length < 32) throw new Error("AI_KEY_ENCRYPTION_SECRET is missing or too short. Add a random secret of at least 32 characters in Supabase Edge Function Secrets.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}
function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
async function decryptKey(ciphertext: string, iv: string): Promise<string> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (secret.length < 32) throw new Error("AI_KEY_ENCRYPTION_SECRET is missing or too short.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, key, base64ToBytes(ciphertext));
  return new TextDecoder().decode(plain);
}
Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return json({ error: "Only POST requests are supported." }, 405, origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({ error: "This website origin is not allowed." }, 403, origin);
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return json({ error: "Please sign in as the website owner." }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL") || "";
  const secretKey = getSecretKey();
  if (!url || !secretKey) return json({ error: "Supabase server configuration is missing." }, 503, origin);
  const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await admin.auth.getUser(bearer);
  if (userError || !userData?.user) return json({ error: "Your session is invalid. Sign in again." }, 401, origin);
  if (String(userData.user.email || "").toLowerCase() !== OWNER_EMAIL) return json({ error: "Only the PusoAI website owner can manage Google Gemini." }, 403, origin);
  let body: { action?: string; apiKey?: string };
  try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400, origin); }
  const action = body?.action;
  if (action === "status") {
    const { data, error } = await admin.from("ai_provider_secrets").select("provider").eq("provider", PROVIDER).maybeSingle();
    if (error) return json({ error: "Could not check saved Gemini configuration." }, 503, origin);
    return json({ configured: Boolean(data) || Boolean(Deno.env.get("GEMINI_API_KEY")), provider: PROVIDER }, 200, origin);
  }
  if (action === "test") {
    const { data, error } = await admin.from("ai_provider_secrets")
      .select("ciphertext,iv").eq("provider", PROVIDER).maybeSingle();
    if (error) return json({ error: "Could not read the saved Gemini configuration." }, 503, origin);
    let apiKey = Deno.env.get("GEMINI_API_KEY") || "";
    if (data?.ciphertext && data?.iv) {
      try { apiKey = await decryptKey(data.ciphertext, data.iv); }
      catch { return json({ error: "Could not decrypt the saved Gemini key. Check AI_KEY_ENCRYPTION_SECRET." }, 503, origin); }
    }
    if (!apiKey) return json({ error: "No Gemini API key is configured. Save a valid key first." }, 400, origin);
    const verify = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=20", {
      method: "GET", headers: { "x-goog-api-key": apiKey },
    });
    const result = await verify.json().catch(() => ({}));
    if (!verify.ok) {
      const message = String(result?.error?.message || "");
      return json({ error: message ? "Google Gemini API test failed: " + message.slice(0, 220) : "Google rejected the saved Gemini API key." }, 400, origin);
    }
    const modelCount = Array.isArray(result?.models) ? result.models.length : null;
    return json({ ok: true, configured: true, provider: PROVIDER, modelCount }, 200, origin);
  }
  if (action === "save") {
    const apiKey = String(body?.apiKey || "").trim();
    if (apiKey.length < 20 || apiKey.length > 500) return json({ error: "Enter a valid Google Gemini API key." }, 400, origin);
    const verify = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      method: "GET", headers: { "x-goog-api-key": apiKey },
    });
    if (!verify.ok) {
      const detail = await verify.json().catch(() => ({}));
      const message = String(detail?.error?.message || "");
      return json({ error: message ? "Google rejected this API key: " + message.slice(0, 220) : "Google rejected this API key. Check that it is active and has Gemini API access." }, 400, origin);
    }
    let encrypted: { ciphertext: string; iv: string };
    try { encrypted = await encryptKey(apiKey); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Encryption setup is missing." }, 503, origin); }
    const { error } = await admin.from("ai_provider_secrets").upsert({
      provider: PROVIDER, ciphertext: encrypted.ciphertext, iv: encrypted.iv, updated_at: new Date().toISOString(),
    }, { onConflict: "provider" });
    if (error) return json({ error: "Could not save the encrypted Gemini API key." }, 503, origin);
    return json({ saved: true, configured: true, provider: PROVIDER }, 200, origin);
  }
  if (action === "remove") {
    const { error } = await admin.from("ai_provider_secrets").delete().eq("provider", PROVIDER);
    if (error) return json({ error: "Could not remove the saved Gemini API key." }, 503, origin);
    return json({ removed: true, configured: false }, 200, origin);
  }
  return json({ error: "Unknown action. Use status, test, save, or remove." }, 400, origin);
});