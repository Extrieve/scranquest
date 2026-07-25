import type { AppState, ExperienceInput } from "./types";
import { getFirebaseIdToken } from "./auth";

type ApiOptions = Omit<RequestInit, "body"> & { body?: unknown };

async function authenticatedHeaders(headers?: HeadersInit): Promise<Headers> {
  const result = new Headers(headers);
  const token = await getFirebaseIdToken();
  if (token) result.set("Authorization", `Bearer ${token}`);
  return result;
}

async function request<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers = await authenticatedHeaders(options.headers);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    ...options,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || "ScranQuest could not complete that request.");
  }
  return payload as T;
}

async function privatePhotoUrl(path: string): Promise<string | null> {
  const response = await fetch(path, { headers: await authenticatedHeaders() });
  if (!response.ok) return null;
  return URL.createObjectURL(await response.blob());
}

export function releasePhotoUrls(state: AppState): void {
  for (const experience of state.experiences) {
    for (const url of experience.photoUrls) {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    }
  }
}

export const api = {
  state: async () => {
    const state = await request<AppState>("/api/state");
    await Promise.all(state.experiences.map(async (experience) => {
      const urls = await Promise.all(experience.photoUrls.map(privatePhotoUrl));
      experience.photoUrls = urls.filter((url): url is string => Boolean(url));
    }));
    return state;
  },
  startQuest: (countryCode?: string) =>
    request<{ quest: AppState["activeQuest"] }>("/api/quests", {
      method: "POST",
      body: countryCode ? { countryCode } : {},
    }),
  rerollQuest: (questId: string) =>
    request<{ quest: AppState["activeQuest"] }>(`/api/quests/${questId}/reroll`, {
      method: "POST",
    }),
  createExperience: (input: ExperienceInput) =>
    request<{ experienceId: string }>("/api/experiences", {
      method: "POST",
      body: input,
    }),
  uploadPhoto: async (experienceId: string, photo: Blob) => {
    const headers = await authenticatedHeaders({ "Content-Type": photo.type });
    const response = await fetch(`/api/experiences/${experienceId}/photos`, {
      method: "POST",
      headers,
      body: photo,
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) throw new Error(payload.error || "The photo could not be uploaded.");
  },
};
