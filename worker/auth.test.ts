import { describe, expect, it } from "vitest";
import { authenticatedUser, firebaseUserFromPayload, type Env } from "./index";

describe("hosted identity", () => {
  it("creates a stable per-email user and decodes the optional display name", async () => {
    const request = new Request("https://scranquest.example/api/state", {
      headers: {
        "oai-authenticated-user-email": "Explorer@Example.com",
        "oai-authenticated-user-full-name": "Nicol%C3%B2%20Explorer",
        "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
      },
    });

    await expect(authenticatedUser(request, {} as Env)).resolves.toEqual({
      id: "email:explorer@example.com",
      email: "explorer@example.com",
      displayName: "Nicolò Explorer",
    });
  });

  it("uses a verified Firebase email as the provider-independent identity", () => {
    expect(firebaseUserFromPayload({
      sub: "firebase-user-123",
      email: "Explorer@Example.com",
      email_verified: true,
      name: "Nicolò Explorer",
    })).toEqual({
      id: "email:explorer@example.com",
      email: "explorer@example.com",
      displayName: "Nicolò Explorer",
    });
  });

  it("rejects unverified Firebase email accounts", () => {
    expect(() => firebaseUserFromPayload({
      sub: "firebase-user-123",
      email: "explorer@example.com",
      email_verified: false,
    })).toThrow("Verify your email");
  });

  it("fails closed when neither hosted identity nor Cloudflare Access is configured", async () => {
    const request = new Request("https://scranquest.example/api/state");
    await expect(authenticatedUser(request, {} as Env)).rejects.toThrow(
      "Authentication has not been configured",
    );
  });

  it("asks signed-out visitors to sign in when Firebase is configured", async () => {
    const request = new Request("https://scranquest.example/api/state");
    const env = {
      FIREBASE_API_KEY: "test-api-key",
      FIREBASE_APP_ID: "test-app-id",
      FIREBASE_AUTH_DOMAIN: "scranquest.firebaseapp.com",
      FIREBASE_PROJECT_ID: "scranquest",
    } as Env;

    await expect(authenticatedUser(request, env)).rejects.toThrow("Sign in to continue");
  });
});
