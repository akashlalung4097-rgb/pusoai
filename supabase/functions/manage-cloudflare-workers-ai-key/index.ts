
import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER_EMAIL = "pusoai001@gmail.com";

const PROVIDER = "cloudflare_workers_ai";

const ALLOWED_ORIGINS = new Set([
  "https://pusoai.online",
  "https://www.pusoai.online",
  "https://akashlalung4097-rgb.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin":
      origin && ALLOWED_ORIGINS.has(origin) ? origin : "null",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function response(
  body: unknown,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function getSupabaseSecretKey(): string {
  const keysJson = Deno.env.get("SUPABASE_SECRET_KEYS");

  if (keysJson) {
    try {
      const parsed = JSON.parse(keysJson);

      if (typeof parsed === "string") return parsed;
      if (parsed?.default) return String(parsed.default);

      const firstValue = Object.values(parsed ?? {}).find(
        (value) => typeof value === "string",
      );

      if (firstValue) return String(firstValue);
    } catch {
      // Use legacy environment variable below.
    }
  }

  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEY") || "";
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

async function encryptionKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("AI_KEY_ENCRYPTION_SECRET") || "";

  if (secret.length < 32) {
    throw new Error(
      "AI_KEY_ENCRYPTION_SECRET is missing or too short. Add a random secret of at least 32 characters in Supabase Edge Function Secrets.",
    );
  }

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );

  return await crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
}

async function encryptCredentials(value: string): Promise<{
  ciphertext: string;
  iv: string;
}> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

function setupClient(url: string, secretKey: string) {
  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");

  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders(origin),
    });
  }

  if (request.method !== "POST") {
    return response(
      { error: "Only POST requests are supported." },
      405,
      origin,
    );
  }

  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return response(
      { error: "This website origin is not allowed." },
      403,
      origin,
    );
  }

  const bearer = request.headers.get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!bearer) {
    return response(
      { error: "Please sign in as the website owner." },
      401,
      origin,
    );
  }

  const url = Deno.env.get("SUPABASE_URL") || "";
  const secretKey = getSupabaseSecretKey();

  if (!url || !secretKey) {
    return response(
      { error: "Supabase server configuration is missing." },
      503,
      origin,
    );
  }

  const admin = setupClient(url, secretKey);

  const { data: userData, error: userError } =
    await admin.auth.getUser(bearer);

  if (userError || !userData?.user) {
    return response(
      { error: "Your session is invalid. Sign in again." },
      401,
      origin,
    );
  }

  if (
    String(userData.user.email || "").toLowerCase() !== OWNER_EMAIL
  ) {
    return response(
      { error: "Only the PusoAI website owner can manage Cloudflare Workers AI." },
      403,
      origin,
    );
  }

  let body: {
    action?: string;
    accountId?: string;
    apiToken?: string;
  };

  try {
    body = await request.json();
  } catch {
    return response(
      { error: "Request body must be valid JSON." },
      400,
      origin,
    );
  }

  const action = body?.action;

  // CHECK SAVED KEY STATUS
  if (action === "status") {
    const { data, error } = await admin
      .from("ai_provider_secrets")
      .select("provider")
      .eq("provider", PROVIDER)
      .maybeSingle();

    if (error) {
      console.error("Cloudflare status query failed:", error.message);

      return response(
        { error: "Could not check saved Cloudflare configuration." },
        503,
        origin,
      );
    }

    return response(
      {
        configured: Boolean(data) ||
          Boolean(
            Deno.env.get("CLOUDFLARE_ACCOUNT_ID") &&
            Deno.env.get("CLOUDFLARE_API_TOKEN")
          ),
      },
      200,
      origin,
    );
  }

  // SAVE CLOUDFLARE CREDENTIALS
  if (action === "save") {
    const accountId = String(body?.accountId || "").trim();
    const apiToken = String(body?.apiToken || "").trim();

    if (!/^[a-f0-9]{32}$/i.test(accountId)) {
      return response(
        { error: "Enter a valid 32-character Cloudflare Account ID." },
        400,
        origin,
      );
    }

    if (apiToken.length < 20 || apiToken.length > 1000) {
      return response(
        { error: "Enter a valid Cloudflare API token." },
        400,
        origin,
      );
    }

    // Verify Cloudflare token.
    const verifyResponse = await fetch(
      "https://api.cloudflare.com/client/v4/user/tokens/verify",
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    const verifyData = await verifyResponse.json().catch(() => ({}));

    if (!verifyResponse.ok || verifyData?.success !== true) {
      return response(
        { error: "Cloudflare rejected this API token. Check that it is active." },
        400,
        origin,
      );
    }

    let encrypted: {
      ciphertext: string;
      iv: string;
    };

    try {
      encrypted = await encryptCredentials(
        JSON.stringify({ accountId, apiToken }),
      );
    } catch (error) {
      return response(
        {
          error: error instanceof Error
            ? error.message
            : "Encryption setup is missing.",
        },
        503,
        origin,
      );
    }

    const { error } = await admin
      .from("ai_provider_secrets")
      .upsert(
        {
          provider: PROVIDER,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "provider" },
      );

    if (error) {
      console.error("Cloudflare credentials save failed:", error.message);

      return response(
        { error: "Could not save encrypted Cloudflare credentials." },
        503,
        origin,
      );
    }

    return response(
      { saved: true, configured: true },
      200,
      origin,
    );
  }

  // REMOVE SAVED CREDENTIALS
  if (action === "remove") {
    const { error } = await admin
      .from("ai_provider_secrets")
      .delete()
      .eq("provider", PROVIDER);

    if (error) {
      return response(
        { error: "Could not remove saved Cloudflare credentials." },
        503,
        origin,
      );
    }

    return response(
      { removed: true, configured: false },
      200,
      origin,
    );
  }

  return response(
    { error: "Unknown action. Use status, save, or remove." },
    400,
    origin,
  );
});
