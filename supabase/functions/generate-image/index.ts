import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://pusoai.online",
  "https://www.pusoai.online",
  "https://akashlalung4097-rgb.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

const PROVIDER = "cloudflare_workers_ai";
const TEXT_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const EDIT_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
const MAX_PROMPT_LENGTH = 1800;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

// Server-enforced daily caps (Asia/Kolkata calendar day).
const VISITOR_DAILY_LIMIT = 10;
const IP_DAILY_LIMIT = 20;
const GLOBAL_DAILY_LIMIT = 100;

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function getClientIp(request: Request): string {
  // Supabase's hosted Edge Functions sit behind Cloudflare. Prefer the client
  // address Cloudflare supplies; do not trust the client-controlled first XFF item.
  const value = request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") || "";
  return value.trim().slice(0, 100);
}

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
  const jsonKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (jsonKeys) {
    try {
      const parsed = JSON.parse(jsonKeys);
      if (typeof parsed === "string") return parsed;
      if (parsed?.default) return String(parsed.default);
      const first = Object.values(parsed ?? {}).find((v) => typeof v === "string");
      if (first) return String(first);
    } catch {
      // Fall through to legacy secret names.
    }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEY") || "";
}

function getAllowedPublishableKeys(): Set<string> {
  const allowed = new Set<string>();
  const jsonKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");

  if (jsonKeys) {
    try {
      const parsed = JSON.parse(jsonKeys);
      if (typeof parsed === "string" && parsed.trim()) {
        allowed.add(parsed.trim());
      } else if (parsed && typeof parsed === "object") {
        for (const value of Object.values(parsed)) {
          if (typeof value === "string" && value.trim()) {
            allowed.add(value.trim());
          }
        }
      }
    } catch {
      // Fall back to the single-key compatibility variables below.
    }
  }

  for (const name of ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"]) {
    const value = Deno.env.get(name)?.trim();
    if (value) allowed.add(value);
  }

  return allowed;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function decryptCredentials(ciphertext: string, iv: string): Promise<{ accountId: string; apiToken: string }> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (secret.length < 32) throw new Error("AI_KEY_ENCRYPTION_SECRET is missing or too short.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    key,
    base64ToBytes(ciphertext),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plain));
  if (!/^[a-f0-9]{32}$/i.test(String(parsed.accountId || "")) || typeof parsed.apiToken !== "string") {
    throw new Error("Saved Cloudflare credentials are invalid.");
  }
  return { accountId: parsed.accountId, apiToken: parsed.apiToken };
}


function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function decryptGeminiApiKey(ciphertext: string, iv: string): Promise<string> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (secret.length < 32) throw new Error("AI_KEY_ENCRYPTION_SECRET is missing or too short.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    key,
    base64ToBytes(ciphertext),
  );
  return new TextDecoder().decode(plain).trim();
}

async function generateWithGemini(apiKey: string, prompt: string, imageBytes: Uint8Array | null): Promise<{ image: string; mimeType: string }> {
  const parts: Record<string, unknown>[] = [{ text: prompt }];
  if (imageBytes) {
    parts.push({ inlineData: { mimeType: "image/jpeg", data: bytesToBase64(imageBytes) } });
  }
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ["IMAGE", "TEXT"] } }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = String(payload?.error?.message || "Google Gemini image generation failed.");
    throw new Error("Gemini API error (HTTP " + response.status + "): " + message.slice(0, 320));
  }
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const candidate of candidates) {
    const candidateParts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    for (const part of candidateParts) {
      const data = part?.inlineData?.data || part?.inline_data?.data;
      const mimeType = part?.inlineData?.mimeType || part?.inline_data?.mime_type || "image/png";
      if (typeof data === "string" && data.length > 100 && String(mimeType).startsWith("image/")) {
        return { image: data, mimeType: String(mimeType) };
      }
    }
  }
  throw new Error("Gemini returned no image. Try a different prompt or check Gemini image-model availability.");
}

function safeImageDimensions(width: unknown, height: unknown): { width: number; height: number } {
  const w = Number(width);
  const h = Number(height);
  const valid = (n: number) => Number.isInteger(n) && n >= 256 && n <= 1920;
  return {
    width: valid(w) ? w : 1024,
    height: valid(h) ? h : 1024,
  };
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return json({ error: "Only POST requests are supported." }, 405, origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({ error: "This website origin is not allowed." }, 403, origin);

  // A publishable key is public, but it must still belong to this project.
  // verify_jwt is not a substitute for checking API-key ownership, and Origin
  // can be spoofed by non-browser clients.
  const apikey = request.headers.get("apikey") || "";
  const allowedPublishableKeys = getAllowedPublishableKeys();
  if (allowedPublishableKeys.size === 0) {
    console.error("Supabase publishable-key environment variables are missing.");
    return json({ error: "Supabase publishable-key configuration is missing." }, 503, origin);
  }
  if (!apikey || !allowedPublishableKeys.has(apikey)) {
    return json({ error: "A valid PusoAI Supabase publishable key is required." }, 401, origin);
  }

  let body: {
    prompt?: string;
    clientId?: string;
    image_b64?: string;
    outputWidth?: number;
    outputHeight?: number;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400, origin);
  }

  const prompt = String(body?.prompt || "").trim();
  if (prompt.length < 5 || prompt.length > MAX_PROMPT_LENGTH) {
    return json({ error: "The submitted prompt and composition guidance must be between 5 and 1,800 characters." }, 400, origin);
  }

  const imageB64 = typeof body.image_b64 === "string" ? body.image_b64.trim() : "";
  let imageBytes: Uint8Array | null = null;
  if (imageB64) {
    if (imageB64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 16) {
      return json({ error: "Reference photo is too large. Choose a smaller image." }, 413, origin);
    }
    // Reject malformed/non-JPEG input before consuming the visitor's daily quota.
    if (
      imageB64.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(imageB64)
    ) {
      return json({ error: "Reference photo data is invalid. Please choose the image again." }, 400, origin);
    }
    try {
      imageBytes = base64ToBytes(imageB64);
    } catch {
      return json({ error: "Reference photo could not be decoded. Please choose the image again." }, 400, origin);
    }
    if (imageBytes.byteLength > MAX_IMAGE_BYTES) {
      return json({ error: "Reference photo is too large. Choose a smaller image." }, 413, origin);
    }
    if (
      imageBytes.byteLength < 3 ||
      imageBytes[0] !== 0xff ||
      imageBytes[1] !== 0xd8 ||
      imageBytes[2] !== 0xff
    ) {
      return json({ error: "Reference photo must be a valid JPEG image." }, 400, origin);
    }
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const secretKey = getSecretKey();
  if (!supabaseUrl || !secretKey) {
    return json({ error: "Supabase server configuration is missing." }, 503, origin);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: saved, error: readError } = await admin
    .from("ai_provider_secrets")
    .select("ciphertext,iv")
    .eq("provider", PROVIDER)
    .maybeSingle();

  if (readError) {
    console.error("Cloudflare credential lookup failed:", readError.message);
    return json({ error: "Could not read the saved AI provider configuration." }, 503, origin);
  }

  let credentials: { accountId: string; apiToken: string } | null = null;
  let cloudflareSetupError = "";
  if (saved?.ciphertext && saved?.iv) {
    try {
      credentials = await decryptCredentials(saved.ciphertext, saved.iv);
    } catch (error) {
      cloudflareSetupError = "Cloudflare credentials could not be unlocked.";
      console.error("Cloudflare credential decryption failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
  const { data: geminiSaved, error: geminiReadError } = await admin
    .from("ai_provider_secrets")
    .select("ciphertext,iv")
    .eq("provider", "google_gemini")
    .maybeSingle();
  if (geminiReadError) {
    console.error("Gemini credential lookup failed:", geminiReadError.message);
    return json({ error: "Could not read the saved Gemini provider configuration." }, 503, origin);
  }
  let geminiApiKey = "";
  if (geminiSaved?.ciphertext && geminiSaved?.iv) {
    try {
      geminiApiKey = await decryptGeminiApiKey(geminiSaved.ciphertext, geminiSaved.iv);
    } catch (error) {
      console.error("Gemini credential decryption failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
  if (!credentials && !geminiApiKey) {
    return json({ error: "No image provider is configured. Save Cloudflare Workers AI or Google Gemini in the owner Admin Panel." }, 503, origin);
  }

  // Consume quota in PostgreSQL before making any paid Cloudflare request.
  // Raw IP/visitor IDs are never stored: only keyed hashes are written to the quota table.
  const encryptionSecret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";
  if (encryptionSecret.length < 32) {
    return json({ error: "Server quota protection is not configured. Ask the owner to check AI_KEY_ENCRYPTION_SECRET." }, 503, origin);
  }

  const clientIp = getClientIp(request);
  const visitorId = typeof body.clientId === "string" ? body.clientId.trim().slice(0, 128) : "";
  if (!clientIp || !visitorId) {
    return json({ error: "Could not identify this visitor for AI generation protection. Please refresh and try again." }, 503, origin);
  }

  let ipHash: string;
  let visitorHash: string;
  try {
    [ipHash, visitorHash] = await Promise.all([
      sha256Hex(`pusoai:ip:${encryptionSecret}:${clientIp}`),
      sha256Hex(`pusoai:visitor:${encryptionSecret}:${visitorId}`),
    ]);
  } catch (error) {
    console.error("AI quota identifier hashing failed:", error instanceof Error ? error.message : "unknown error");
    return json({ error: "Could not initialize AI generation protection. Please try again." }, 503, origin);
  }

  const { data: quota, error: quotaError } = await admin.rpc("consume_pusoai_ai_generation", {
    p_ip_hash: ipHash,
    p_visitor_hash: visitorHash,
    p_ip_daily_limit: IP_DAILY_LIMIT,
    p_visitor_daily_limit: VISITOR_DAILY_LIMIT,
    p_global_daily_limit: GLOBAL_DAILY_LIMIT,
  });

  if (quotaError) {
    console.error("AI generation quota check failed:", quotaError.message);
    return json({
      error: "AI generation protection is not installed yet. The website owner must run supabase/ai-generation-rate-limit.sql in Supabase SQL Editor.",
    }, 503, origin);
  }

  if (!quota || quota.allowed !== true) {
    const scope = String(quota?.scope || "visitor");
    const resetAt = typeof quota?.reset_at === "string" ? quota.reset_at : null;
    const errorMessage = scope === "global"
      ? "PusoAI has reached its daily AI generation capacity. Please try again after the daily reset."
      : scope === "ip"
        ? "This network has reached its daily AI generation limit. Please try again after the daily reset."
        : "You have reached your daily AI generation limit. Please try again after the daily reset.";
    return json({
      error: errorMessage,
      code: "AI_DAILY_LIMIT_REACHED",
      scope,
      limit: Number(quota?.limit || 0),
      remaining: 0,
      reset_at: resetAt,
    }, 429, origin);
  }

  const dimensions = safeImageDimensions(body.outputWidth, body.outputHeight);
  let cloudflareFailure = cloudflareSetupError;
  if (credentials) {
    const model = imageB64 ? EDIT_MODEL : TEXT_MODEL;
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${credentials.accountId}/ai/run/${model}`;
    try {
      const headers = { Authorization: `Bearer ${credentials.apiToken}` };
      let cloudflareResponse: Response;
      if (imageBytes) {
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("input_image_0", new Blob([imageBytes], { type: "image/jpeg" }), "reference.jpg");
        form.append("width", String(dimensions.width));
        form.append("height", String(dimensions.height));
        cloudflareResponse = await fetch(endpoint, { method: "POST", headers, body: form });
      } else {
        cloudflareResponse = await fetch(endpoint, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, steps: 4 }),
        });
      }
      const result = await cloudflareResponse.json().catch(() => null);
      if (cloudflareResponse.ok && result?.success !== false) {
        const image = result?.result?.image || result?.image;
        if (typeof image === "string" && image.length > 100) {
          return json({ b64_json: image, mime_type: "image/jpeg", provider: "cloudflare_workers_ai" }, 200, origin);
        }
        cloudflareFailure = "Cloudflare returned no image.";
      } else {
        const providerMessage = Array.isArray(result?.errors)
          ? result.errors.map((e: { message?: string }) => e?.message).filter(Boolean).join("; ")
          : "";
        cloudflareFailure = providerMessage || `Cloudflare request failed (HTTP ${cloudflareResponse.status}).`;
      }
    } catch (error) {
      cloudflareFailure = error instanceof Error ? error.message : "Cloudflare network request failed.";
    }

    // Apply the moderation guard to both HTTP error responses and thrown AiError
    // exceptions. Cloudflare can report NSFW prompts through either path; never
    // send a moderation-blocked prompt to Gemini as an automatic fallback.
    if (/nsfw|content.?policy|safety.?filter|moderation|unsafe.?prompt|prompt.*blocked|blocked.*prompt/i.test(cloudflareFailure)) {
      return json({
        error: "Cloudflare's content-safety filter blocked this prompt. Please revise it to a safe, non-explicit image description.",
        code: "CONTENT_POLICY_BLOCKED",
        provider: "cloudflare_workers_ai",
      }, 422, origin);
    }
    console.warn("Cloudflare generation failed; checking Gemini fallback:", cloudflareFailure);
  }

  if (geminiApiKey) {
    try {
      const generated = await generateWithGemini(geminiApiKey, prompt, imageBytes);
      return json({
        b64_json: generated.image,
        mime_type: generated.mimeType,
        provider: "google_gemini",
        fallback: Boolean(credentials),
      }, 200, origin);
    } catch (error) {
      const geminiMessage = error instanceof Error ? error.message : "Gemini image generation failed.";
      console.error("Gemini fallback failed:", geminiMessage);
      const quotaExceeded = /HTTP 429|quota|rate.?limit|resource_exhausted/i.test(geminiMessage);
      const userMessage = quotaExceeded
        ? "Google Gemini backup is temporarily unavailable because its API quota or rate limit has been reached. Check Google AI Studio Usage & Billing, then wait for the quota reset or enable billing if appropriate."
        : cloudflareFailure
          ? `Cloudflare failed: ${cloudflareFailure.slice(0, 180)} Gemini fallback failed: ${geminiMessage.slice(0, 260)}`
          : geminiMessage;
      return json({
        error: userMessage,
        code: quotaExceeded ? "GEMINI_QUOTA_EXCEEDED" : "GEMINI_FALLBACK_FAILED",
        provider: "google_gemini",
      }, quotaExceeded ? 429 : 502, origin);
    }
  }

  return json({
    error: cloudflareFailure
      ? `Cloudflare Workers AI failed: ${cloudflareFailure.slice(0, 300)} Gemini is not configured as a fallback.`
      : "No image provider is configured.",
  }, 502, origin);
});
