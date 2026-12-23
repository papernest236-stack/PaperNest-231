let app;

try {
  app = require("../server");
} catch (error) {
  console.error("SERVER LOAD ERROR:", error);
}

module.exports = (req, res) => {
  if (!app) {
    return res.status(500).json({
      ok: false,
      message: "Server failed to load. Check Runtime Logs."
    });
  }

  return app(req, res);
};
