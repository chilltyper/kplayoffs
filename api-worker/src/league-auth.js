function base64UrlEncode(bytes) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = base64.padEnd(
    Math.ceil(base64.length / 4) * 4,
    "="
  );

  return Uint8Array.from(
    atob(padded),
    character => character.charCodeAt(0)
  );
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256"
    },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );

  return base64UrlEncode(new Uint8Array(signature));
}

export async function createSession(env) {
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payload = String(expiresAt);
  const signature = await sign(payload, env.SESSION_SECRET);

  return `${payload}.${signature}`;
}

export async function verifySession(token, env) {
  if (!token || !env.SESSION_SECRET) {
    return false;
  }

  const parts = token.split(".");

  if (parts.length !== 2) {
    return false;
  }

  const [payload, suppliedSignature] = parts;
  const expiresAt = Number(payload);

  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  const expectedSignature = await sign(
    payload,
    env.SESSION_SECRET
  );

  const supplied = base64UrlDecode(suppliedSignature);
  const expected = base64UrlDecode(expectedSignature);

  if (supplied.length !== expected.length) {
    return false;
  }

  let difference = 0;

  for (let i = 0; i < supplied.length; i++) {
    difference |= supplied[i] ^ expected[i];
  }

  return difference === 0;
}

export function sessionCookie(token, request) {
  const secure = new URL(request.url).protocol === "https:";

  return [
    `league_session=${token}`,
    "HttpOnly",
    "SameSite=None",
    "Path=/",
    "Max-Age=604800",
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearSessionCookie(request) {
  const secure = new URL(request.url).protocol === "https:";

  return [
    "league_session=",
    "HttpOnly",
    "SameSite=None",
    "Path=/",
    "Max-Age=0",
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}