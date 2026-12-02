// The Fidato Printer app's routing (routing.js), run by the web's vitest.
import { ours, opens } from "./routing.js";

const SITE = "https://pms.fidatohotels.com";

describe("Fidato Printer: where a window opens", () => {
  it("a PMS page opens inside the app", () => {
    expect(opens(SITE, `${SITE}/h/5EL/stays/1/registration-card`)).toBe("app");
    expect(opens(SITE, SITE)).toBe("app");
  });
  it("another web address opens in the computer's browser", () => {
    expect(opens(SITE, "https://pms.fidatohotels.com.evil.example/x")).toBe("browser");
    expect(opens(SITE, "https://wa.me/919999999999")).toBe("browser");
  });
  it("anything else is refused", () => {
    expect(opens(SITE, "about:blank")).toBe("deny");
    expect(opens(SITE, "file:///C:/x")).toBe("deny");
    expect(ours(SITE, undefined)).toBe(false);
  });
});
