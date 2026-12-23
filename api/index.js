// Vercel catch-all function for the PaperNest Express API.
const app = require("../server");

module.exports = (req, res) => {
  const originalPath = req.query?.__path;

  if (typeof originalPath === "string" && originalPath.startsWith("/api/")) {
    const queryString = req.url.includes("?")
      ? req.url.slice(req.url.indexOf("?"))
      : "";

    req.url = originalPath + queryString.replace(/([?&])__path=[^&]*&?/, "$1").replace(/[?&]$/, "");
  }

  return app(req, res);
};
