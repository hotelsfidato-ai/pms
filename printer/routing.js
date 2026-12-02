// Where a page, a link or a new window goes in the Fidato Printer app (1.2.0).
// Its own file so a test can read it without Electron (routing.test.mjs).

/** A PMS address: only these may be shown in the app, or ask it to print. */
const ours = (site, url) => typeof url === "string" && (url === site || url.startsWith(`${site}/`));

/** A new window: "app" for a PMS page (a desk document opens in a window of
    the app, so its Print prints here - the owner, 2 December), "browser" for
    any other web address, "deny" for anything else. */
const opens = (site, url) => (ours(site, url) ? "app" : /^https?:\/\//.test(url) ? "browser" : "deny");

module.exports = { ours, opens };
