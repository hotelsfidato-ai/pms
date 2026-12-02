import { describe, expect, it } from "vitest";
import { describeError } from "./States";
import { ApiError } from "@/lib/api";

/* ══════════════════════════════════════════════════════════════════
   ERROR INTERPRETATION

   Every failure comes from the API as an ApiError with a status and
   the server's own sentence. The status names the kind of failure in
   plain words; the server's sentence is kept, because it is the part
   a clerk can act on. (PAT-21: the Firestore branches this replaced
   never fired after the move to the API.)
   ══════════════════════════════════════════════════════════════════ */

describe("describeError", () => {
  it("names a lost connection and keeps the API's own sentence", () => {
    const result = describeError(
      new ApiError(0, "Could not reach the server. Showing the last data received."),
    );
    expect(result.title).toBe("No connection");
    expect(result.message).toContain("last data received");
  });

  it("names a role refusal and keeps the server's reason, which says who may", () => {
    const result = describeError(new ApiError(403, "Refunds are for the GM. Ask one of them."));
    expect(result.title).toBe("Your role cannot do this");
    expect(result.message).toBe("Refunds are for the GM. Ask one of them.");
  });

  it("points at People when a refusal came without a reason", () => {
    const result = describeError(new ApiError(403, "Request failed (403)."));
    expect(result.message).toContain("People");
  });

  it("keeps a conflict's reason verbatim", () => {
    const result = describeError(new ApiError(409, "Room 204 is already taken."));
    expect(result.message).toBe("Room 204 is already taken.");
  });

  /* The browser's shape: a plain Error with a status (MEMORY: ApiError
     has two shapes). Read by shape, not instanceof. */
  it("reads the status from the object the browser hands over", () => {
    const result = describeError(Object.assign(new Error("Request failed (403)."), { status: 403 }));
    expect(result.title).toBe("Your role cannot do this");
  });

  it("no longer offers a Firebase index link", () => {
    const result = describeError(new Error("The query requires an index. https://console.firebase.google.com/x"));
    expect(result).not.toHaveProperty("indexUrl");
  });

  /* ⚠️ Falls back to the raw message rather than a reassuring one. An
     unrecognised error the reader can quote beats a tidy sentence. */
  it("passes an unknown error through verbatim", () => {
    expect(describeError(new Error("Some novel failure")).message).toBe("Some novel failure");
  });

  it("says nothing when there is no error", () => {
    expect(describeError(null)).toEqual({});
    expect(describeError(undefined)).toEqual({});
  });
});
