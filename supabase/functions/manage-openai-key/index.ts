import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER_EMAIL = "pusoai001@gmail.com".toLowerCase();
const ALLOWED_ORIGINS = new Set([
  "https://pusoai.online",
  "https://www.pusoai.online",
  "https://akashlalung4097-rgb.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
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
function response(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function getSupabaseSecretKey(): string {
  const keysJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keysJson) {
    try {
      const parsed = JSON.parse(keysJson);
      if (typeof parsed === "string") return parsed;
      if (parsed?.default) return String(parsed.default);
      const firstValue = Object.values(parsed ?? {}).find((value) => typeof value === "string");
      if (firstValue) return String(firstValue);
    } catch { /* use legacy env var below */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
async function encryptionKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (secret.length < 32) throw new Error("AI_KEY_ENCRYPTION_SECRET is missing or too short. Add a random secret of at least 32 characters in Supabase Edge Function Secrets.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptApiKey(apiKey: string): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(apiKey));
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}
async function decryptApiKey(ciphertext: string, ivText: string): Promise<string> {
  const key = await encryptionKey();
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(ivText) }, key, base64ToBytes(ciphertext));
  return new TextDecoder().decode(decrypted);
}
function setupClient(url: string, secretKey: string) {
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return response({ error: "Only POST requests are supported." }, 405, origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return response({ error: "This website origin is not allowed." }, 403, origin);

  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return response({ error: "Please sign in as the website owner." }, 401, origin);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) return response({ error: "Supabase server configuration is missing." }, 503, origin);
  const admin = setupClient(url, secretKey);
  const { data: userData, error: userError } = await admin.auth.getUser(bearer);
  if (userError || !userData?.user) return response({ error: "Your session is invalid. Sign in again." }, 401, origin);
  if (String(userData.user.email || "").toLowerCase() !== OWNER_EMAIL) {
    return response({ error: "Only the configured website owner can manage this API key." }, 403, origin);
  }

  let body: { action?: string; apiKey?: string };
  try { body = await request.json(); } catch { return response({ error: "Request body must be valid JSON." }, 400, origin); }
  const action = body?.action;
  if (action === "status") {
    const { data, error } = await admin.from("ai_provider_secrets").select("provider").eq("provider", "openai").maybeSingle();
    if (error) {
      console.error("Key status query failed:", error.message);
      return response({ error: "Key storage is not configured. Run the included AI generation SQL." }, 503, origin);
    }
    const envKey = !!Deno.env.get("OPENAI_API_KEY");
    return response({ configured: !!data || envKey }, 200, origin);
  }
  if (action === "save") {
    const apiKey = String(body?.apiKey || "").trim();
    if (apiKey.length < 20 || apiKey.length > 500 || !apiKey.startsWith("sk-")) {
      return response({ error: "Enter a valid-looking OpenAI API key starting with sk-." }, 400, origin);
    }
    let encrypted: { ciphertext: string; iv: string };
    try { encrypted = await encryptApiKey(apiKey); }
    catch (error) { return response({ error: error instanceof Error ? error.message : "Encryption setup is missing." }, 503, origin); }
    const { error } = await admin.from("ai_provider_secrets").upsert({ provider: "openai", ...encrypted, updated_at: new Date().toISOString() }, { onConflict: "provider" });
    if (error) {
      console.error("Could not store encrypted OpenAI key:", error.message);
      return response({ error: "Could not save the encrypted key. Check the included SQL setup and Supabase function secrets." }, 503, origin);
    }
    return response({ saved: true }, 200, origin);
  }
  if (action === "remove") {
    const { error } = await admin.from("ai_provider_secrets").delete().eq("provider", "openai");
    if (error) return response({ error: "Could not remove the saved key." }, 503, origin);
    return response({ removed: true }, 200, origin);
  }
  return response({ error: "Unknown action. Use status, save, or remove." }, 400, origin);
});
