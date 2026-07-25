import type { AppState, ExperienceInput } from "./types";

type ApiOptions = Omit<RequestInit, "body"> & { body?: unknown };

async function request<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || "ScranQuest could not complete that request.");
  }
  return payload as T;
}

export const api = {
  state: () => request<AppState>("/api/state"),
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
    const response = await fetch(`/api/experiences/${experienceId}/photos`, {
      method: "POST",
      headers: { "Content-Type": photo.type },
      body: photo,
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) throw new Error(payload.error || "The photo could not be uploaded.");
  },
};
