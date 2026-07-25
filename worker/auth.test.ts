import { describe, expect, it } from "vitest";
import { authenticatedUser, type Env } from "./index";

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
      id: "sites:explorer@example.com",
      email: "explorer@example.com",
      displayName: "Nicolò Explorer",
    });
  });

  it("fails closed when neither hosted identity nor Cloudflare Access is configured", async () => {
    const request = new Request("https://scranquest.example/api/state");
    await expect(authenticatedUser(request, {} as Env)).rejects.toThrow(
      "Authentication has not been configured",
    );
  });
});
