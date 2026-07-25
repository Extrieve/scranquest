import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { validateExperienceInput } from "./validation";

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  APP_ENV?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_APP_ID?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_PROJECT_ID?: string;
  TEAM_DOMAIN?: string;
  POLICY_AUD?: string;
  DEV_USER_ID?: string;
  DEV_USER_EMAIL?: string;
  DEV_USER_NAME?: string;
}

type AuthUser = {
  id: string;
  email: string;
  displayName: string;
};

type CountryRow = {
  code: string;
  name: string;
  region: string;
  visit_count: number;
  average_rating: number | null;
};

type ExperienceRow = {
  id: string;
  country_code: string;
  country_name: string;
  dish_name: string;
  restaurant: string;
  visited_on: string;
  rating: number | null;
  notes: string;
  created_at: string;
  photo_ids: string | null;
};

const remoteKeySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const firebaseKeySet = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  const status =
    message.startsWith("Not found") ? 404 :
    message.startsWith("Unauthorized") ? 401 :
    message.startsWith("Unavailable") ? 503 :
    message.startsWith("Conflict") ? 409 :
    400;
  return json({ error: message.replace(/^(Not found|Unauthorized|Unavailable|Conflict):\s*/, "") }, status);
}

async function readJson(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (contentLength > 64 * 1024) throw new Error("Request is too large.");
  try {
    return await request.json();
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function fallbackDisplayName(email: string): string {
  const prefix = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  return prefix ? prefix.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Explorer";
}

function accessDisplayName(payload: JWTPayload, email: string): string {
  const named = typeof payload.name === "string" ? payload.name.trim() : "";
  if (named) return named.slice(0, 120);
  return fallbackDisplayName(email);
}

function sitesDisplayName(request: Request, email: string): string {
  const encoded = request.headers.get("oai-authenticated-user-full-name");
  const encoding = request.headers.get("oai-authenticated-user-full-name-encoding");
  if (encoded && encoding === "percent-encoded-utf-8") {
    try {
      const name = decodeURIComponent(encoded).trim();
      if (name) return name.slice(0, 120);
    } catch {
      // Fall back to the email-derived display name for malformed metadata.
    }
  }
  return fallbackDisplayName(email);
}

function emailIdentity(email: string): string {
  return `email:${email.trim().toLowerCase()}`;
}

export function firebaseUserFromPayload(payload: JWTPayload): AuthUser {
  const id = typeof payload.sub === "string" ? payload.sub : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!id || !email || payload.email_verified !== true) {
    throw new Error("Unauthorized: Verify your email before continuing.");
  }
  return {
    id: emailIdentity(email),
    email,
    displayName: accessDisplayName(payload, email),
  };
}

function firebaseConfig(env: Env) {
  const values = {
    apiKey: env.FIREBASE_API_KEY || "",
    appId: env.FIREBASE_APP_ID || "",
    authDomain: env.FIREBASE_AUTH_DOMAIN || "",
    projectId: env.FIREBASE_PROJECT_ID || "",
  };
  if (Object.values(values).some((value) => !value || value.startsWith("REPLACE_"))) {
    throw new Error("Unavailable: Registration has not been configured.");
  }
  return values;
}

export async function authenticatedUser(request: Request, env: Env): Promise<AuthUser> {
  const url = new URL(request.url);
  const localRequest = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (env.APP_ENV === "development" && localRequest && env.DEV_USER_ID && env.DEV_USER_EMAIL) {
    return {
      id: env.DEV_USER_ID,
      email: env.DEV_USER_EMAIL,
      displayName: env.DEV_USER_NAME || "Local Explorer",
    };
  }

  const authorization = request.headers.get("Authorization") || "";
  if (authorization.startsWith("Bearer ")) {
    const config = firebaseConfig(env);
    try {
      const { payload } = await jwtVerify(authorization.slice(7), firebaseKeySet, {
        issuer: `https://securetoken.google.com/${config.projectId}`,
        audience: config.projectId,
      });
      return firebaseUserFromPayload(payload);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Unauthorized:")) throw error;
      throw new Error("Unauthorized: Your session is invalid or expired. Sign in again.");
    }
  }

  const sitesEmail = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  if (sitesEmail) {
    return {
      id: emailIdentity(sitesEmail),
      email: sitesEmail,
      displayName: sitesDisplayName(request, sitesEmail),
    };
  }

  const accessToken = request.headers.get("Cf-Access-Jwt-Assertion");
  const firebaseIsConfigured = Boolean(
    env.FIREBASE_API_KEY &&
    env.FIREBASE_APP_ID &&
    env.FIREBASE_AUTH_DOMAIN &&
    env.FIREBASE_PROJECT_ID &&
    !env.FIREBASE_PROJECT_ID.startsWith("REPLACE_"),
  );
  if (!accessToken && firebaseIsConfigured) {
    throw new Error("Unauthorized: Sign in to continue.");
  }

  if (
    !env.TEAM_DOMAIN ||
    !env.POLICY_AUD ||
    env.TEAM_DOMAIN.startsWith("REPLACE_") ||
    env.POLICY_AUD.startsWith("REPLACE_")
  ) {
    throw new Error("Unauthorized: Authentication has not been configured.");
  }
  if (!accessToken) throw new Error("Unauthorized: Sign in to continue.");

  let keySet = remoteKeySets.get(env.TEAM_DOMAIN);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(`${env.TEAM_DOMAIN}/cdn-cgi/access/certs`));
    remoteKeySets.set(env.TEAM_DOMAIN, keySet);
  }
  const { payload } = await jwtVerify(accessToken, keySet, {
    issuer: env.TEAM_DOMAIN,
    audience: env.POLICY_AUD,
  });
  const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  if (!email) throw new Error("Unauthorized: Your identity is missing required details.");
  return { id: emailIdentity(email), email, displayName: accessDisplayName(payload, email) };
}

async function ensureProfile(env: Env, user: AuthUser): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO profiles(id, email, display_name, created_at, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?4)
    ON CONFLICT(id) DO UPDATE SET
      email = excluded.email,
      display_name = excluded.display_name,
      updated_at = excluded.updated_at
  `).bind(user.id, user.email, user.displayName, now).run();
}

async function stateResponse(env: Env, user: AuthUser): Promise<Response> {
  const [countryResults, active, experienceResults] = await Promise.all([
    env.DB.prepare(`
      SELECT c.code, c.name, c.region,
             COUNT(e.id) AS visit_count,
             ROUND(AVG(e.rating), 1) AS average_rating
      FROM countries c
      LEFT JOIN experiences e
        ON e.country_code = c.code AND e.user_id = ?1
      WHERE c.selectable = 1
      GROUP BY c.code, c.name, c.region
      ORDER BY c.name
    `).bind(user.id).all<CountryRow>(),
    env.DB.prepare(`
      SELECT q.id, q.country_code, q.status, q.chosen_at,
             c.name AS country_name, c.region
      FROM quests q
      JOIN countries c ON c.code = q.country_code
      WHERE q.user_id = ?1 AND q.status = 'active'
      LIMIT 1
    `).bind(user.id).first<Record<string, string>>(),
    env.DB.prepare(`
      SELECT e.id, e.country_code, c.name AS country_name, e.dish_name,
             e.restaurant, e.visited_on, e.rating, e.notes, e.created_at,
             GROUP_CONCAT(p.id) AS photo_ids
      FROM experiences e
      JOIN countries c ON c.code = e.country_code
      LEFT JOIN experience_photos p ON p.experience_id = e.id
      WHERE e.user_id = ?1
      GROUP BY e.id
      ORDER BY e.created_at DESC
    `).bind(user.id).all<ExperienceRow>(),
  ]);

  const countries = (countryResults.results || []).map((country) => ({
    code: country.code,
    name: country.name,
    region: country.region,
    tried: Number(country.visit_count) > 0,
    visitCount: Number(country.visit_count),
    averageRating: country.average_rating === null ? null : Number(country.average_rating),
  }));
  const experiences = (experienceResults.results || []).map((experience) => ({
    id: experience.id,
    countryCode: experience.country_code,
    countryName: experience.country_name,
    dishName: experience.dish_name,
    restaurant: experience.restaurant,
    visitedOn: experience.visited_on,
    rating: experience.rating,
    notes: experience.notes,
    photoUrls: experience.photo_ids
      ? experience.photo_ids.split(",").map((id) => `/api/photos/${encodeURIComponent(id)}`)
      : [],
    createdAt: experience.created_at,
  }));
  const activeQuest = active
    ? {
        id: active.id,
        countryCode: active.country_code,
        countryName: active.country_name,
        region: active.region,
        status: active.status,
        chosenAt: active.chosen_at,
      }
    : null;

  return json({
    user: { id: user.id, email: user.email, displayName: user.displayName },
    countries,
    activeQuest,
    experiences,
  });
}

async function availableCountry(env: Env, userId: string, requested?: string, excluded?: string) {
  if (requested) {
    const row = await env.DB.prepare(`
      SELECT c.code, c.name, c.region
      FROM countries c
      WHERE c.code = ?1 AND c.selectable = 1
        AND NOT EXISTS (
          SELECT 1 FROM experiences e WHERE e.user_id = ?2 AND e.country_code = c.code
        )
    `).bind(requested, userId).first<Record<string, string>>();
    if (!row) throw new Error("Conflict: That country is not available for a new quest.");
    return row;
  }
  const row = await env.DB.prepare(`
    SELECT c.code, c.name, c.region
    FROM countries c
    WHERE c.selectable = 1
      AND (?2 IS NULL OR c.code != ?2)
      AND NOT EXISTS (
        SELECT 1 FROM experiences e WHERE e.user_id = ?1 AND e.country_code = c.code
      )
    ORDER BY RANDOM()
    LIMIT 1
  `).bind(userId, excluded || null).first<Record<string, string>>();
  if (!row) throw new Error("Conflict: Every destination has already been explored.");
  return row;
}

async function startQuest(request: Request, env: Env, user: AuthUser): Promise<Response> {
  const body = await readJson(request) as Record<string, unknown>;
  const requested = typeof body.countryCode === "string" ? body.countryCode.toUpperCase() : undefined;
  const active = await env.DB.prepare(
    "SELECT id FROM quests WHERE user_id = ?1 AND status = 'active' LIMIT 1",
  ).bind(user.id).first();
  if (active) throw new Error("Conflict: Finish or reroll your active quest first.");
  const country = await availableCountry(env, user.id, requested);
  const id = crypto.randomUUID();
  const chosenAt = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO quests(id, user_id, country_code, status, chosen_at)
    VALUES (?1, ?2, ?3, 'active', ?4)
  `).bind(id, user.id, country.code, chosenAt).run();
  return json({
    quest: {
      id,
      countryCode: country.code,
      countryName: country.name,
      region: country.region,
      status: "active",
      chosenAt,
    },
  }, 201);
}

async function rerollQuest(questId: string, env: Env, user: AuthUser): Promise<Response> {
  const quest = await env.DB.prepare(`
    SELECT id, country_code FROM quests
    WHERE id = ?1 AND user_id = ?2 AND status = 'active'
  `).bind(questId, user.id).first<{ id: string; country_code: string }>();
  if (!quest) throw new Error("Not found: Active quest not found.");
  const country = await availableCountry(env, user.id, undefined, quest.country_code);
  await env.DB.prepare("UPDATE quests SET country_code = ?1 WHERE id = ?2 AND user_id = ?3")
    .bind(country.code, quest.id, user.id).run();
  return json({
    quest: {
      id: quest.id,
      countryCode: country.code,
      countryName: country.name,
      region: country.region,
      status: "active",
    },
  });
}

async function createExperience(request: Request, env: Env, user: AuthUser): Promise<Response> {
  const input = validateExperienceInput(await readJson(request));
  const country = await env.DB.prepare("SELECT code FROM countries WHERE code = ?1 AND selectable = 1")
    .bind(input.countryCode).first();
  if (!country) throw new Error("Choose a valid country.");

  if (input.questId) {
    const quest = await env.DB.prepare(`
      SELECT id FROM quests
      WHERE id = ?1 AND user_id = ?2 AND country_code = ?3 AND status = 'active'
    `).bind(input.questId, user.id, input.countryCode).first();
    if (!quest) throw new Error("Conflict: That active quest could not be completed.");
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const insert = env.DB.prepare(`
    INSERT INTO experiences(
      id, user_id, quest_id, country_code, dish_name, restaurant,
      visited_on, rating, notes, created_at, updated_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
  `).bind(
    id,
    user.id,
    input.questId || null,
    input.countryCode,
    input.dishName,
    input.restaurant,
    input.visitedOn,
    input.rating,
    input.notes,
    now,
  );
  if (input.questId) {
    await env.DB.batch([
      insert,
      env.DB.prepare(`
        UPDATE quests SET status = 'completed', completed_at = ?1
        WHERE id = ?2 AND user_id = ?3 AND status = 'active'
      `).bind(now, input.questId, user.id),
    ]);
  } else {
    await insert.run();
  }
  return json({ experienceId: id }, 201);
}

function validImage(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") {
    return bytes.slice(0, 8).every((value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index]);
  }
  if (contentType === "image/webp") {
    return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
      new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  }
  return false;
}

async function uploadPhoto(experienceId: string, request: Request, env: Env, user: AuthUser): Promise<Response> {
  const experience = await env.DB.prepare(
    "SELECT id FROM experiences WHERE id = ?1 AND user_id = ?2",
  ).bind(experienceId, user.id).first();
  if (!experience) throw new Error("Not found: Experience not found.");
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM experience_photos WHERE experience_id = ?1",
  ).bind(experienceId).first<{ count: number }>();
  if (Number(count?.count || 0) >= 4) throw new Error("Choose no more than four photos.");

  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
  const declaredSize = Number(request.headers.get("Content-Length") || "0");
  if (declaredSize > 4 * 1024 * 1024) throw new Error("Each prepared photo must be 4 MB or smaller.");
  const buffer = await request.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > 4 * 1024 * 1024) {
    throw new Error("Each prepared photo must be 4 MB or smaller.");
  }
  const bytes = new Uint8Array(buffer);
  if (!validImage(contentType, bytes)) throw new Error("Photos must be valid JPEG, PNG, or WebP images.");

  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const id = crypto.randomUUID();
  const ownerHash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(user.id))),
  ).slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const objectKey = `${ownerHash}/${experienceId}/${id}.${extension}`;
  await env.PHOTOS.put(objectKey, buffer, {
    httpMetadata: { contentType, cacheControl: "private, max-age=3600" },
  });
  try {
    await env.DB.prepare(`
      INSERT INTO experience_photos(id, experience_id, user_id, object_key, mime_type, size_bytes, created_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    `).bind(id, experienceId, user.id, objectKey, contentType, buffer.byteLength, new Date().toISOString()).run();
  } catch (error) {
    await env.PHOTOS.delete(objectKey);
    throw error;
  }
  return json({ photoId: id }, 201);
}

async function servePhoto(photoId: string, env: Env, user: AuthUser): Promise<Response> {
  const photo = await env.DB.prepare(`
    SELECT object_key, mime_type FROM experience_photos
    WHERE id = ?1 AND user_id = ?2
  `).bind(photoId, user.id).first<{ object_key: string; mime_type: string }>();
  if (!photo) throw new Error("Not found: Photo not found.");
  const object = await env.PHOTOS.get(photo.object_key);
  if (!object) throw new Error("Not found: Photo not found.");
  return new Response(object.body, {
    headers: {
      "Content-Type": photo.mime_type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "GET" && path === "/api/auth/config") {
    if (env.APP_ENV === "development") return json({ mode: "development" });
    return json({ mode: "firebase", ...firebaseConfig(env) });
  }

  const user = await authenticatedUser(request, env);
  await ensureProfile(env, user);

  if (request.method === "GET" && path === "/api/state") return stateResponse(env, user);
  if (request.method === "POST" && path === "/api/quests") return startQuest(request, env, user);
  if (request.method === "POST" && /^\/api\/quests\/[^/]+\/reroll$/.test(path)) {
    return rerollQuest(decodeURIComponent(path.split("/")[3]), env, user);
  }
  if (request.method === "POST" && path === "/api/experiences") return createExperience(request, env, user);
  if (request.method === "POST" && /^\/api\/experiences\/[^/]+\/photos$/.test(path)) {
    return uploadPhoto(decodeURIComponent(path.split("/")[3]), request, env, user);
  }
  if (request.method === "GET" && /^\/api\/photos\/[^/]+$/.test(path)) {
    return servePhoto(decodeURIComponent(path.split("/")[3]), env, user);
  }
  return json({ error: "Not found." }, 404);
}

function secureAsset(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; frame-src https://accounts.google.com https://*.firebaseapp.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) return await handleApi(request, env);
      return secureAsset(await env.ASSETS.fetch(request));
    } catch (error) {
      console.error(error);
      return errorResponse(error);
    }
  },
} satisfies ExportedHandler<Env>;
