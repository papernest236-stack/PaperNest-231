require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { put } = require("@vercel/blob");

const app = express();
const isProd = process.env.NODE_ENV === "production";

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Reuse a single PostgreSQL connection pool across warm Vercel invocations.
let pool;
let dbReady;

function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing. Add it in Vercel Environment Variables.");
  }

  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: process.env.PGSSL === "true"
        ? { rejectUnauthorized: false }
        : undefined
    });

    pool.on("error", err => console.error("PostgreSQL pool error:", err));
  }

  return pool;
}

async function ensureDb() {
  if (!dbReady) {
    dbReady = (async () => {
      const db = getPool();

      await db.query(`
        CREATE TABLE IF NOT EXISTS products (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          price INTEGER NOT NULL CHECK(price >= 0),
          category TEXT DEFAULT 'Stationery',
          image_url TEXT DEFAULT '',
          active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS orders (
          id BIGSERIAL PRIMARY KEY,
          customer_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          address TEXT NOT NULL,
          items JSONB NOT NULL,
          subtotal INTEGER NOT NULL,
          utr TEXT NOT NULL,
          payment_image TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK(status IN ('pending','verified','rejected')),
          created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);

      const count = await db.query("SELECT COUNT(*)::int AS n FROM products");

      if (count.rows[0].n === 0) {
        const seeds = [
          ["Premium Notebook Set", "Elegant ruled notebooks for everyday notes.", 1299, "Notebooks", ""],
          ["Pastel Pen Collection", "Smooth-writing pens in a soft pastel palette.", 899, "Pens", ""],
          ["Desk Organizer", "Minimal organizer for a tidy workspace.", 1799, "Desk Accessories", ""],
          ["Planner & Journal Bundle", "Plan your days with a premium planner bundle.", 2199, "Planners", ""],
          ["Artist Sketchbook", "Quality paper for sketches and ideas.", 1499, "Art Supplies", ""],
          ["Sticky Notes Set", "A useful set of colourful page markers.", 499, "Paper Goods", ""]
        ];

        for (const item of seeds) {
          await db.query(
            `INSERT INTO products(name,description,price,category,image_url)
             VALUES($1,$2,$3,$4,$5)`,
            item
          );
        }
      }

      await db.query(`
        INSERT INTO settings(key,value)
        VALUES('upi_id',''),('qr_image','')
        ON CONFLICT(key) DO NOTHING
      `);

      return true;
    })().catch(err => {
      dbReady = null;
      throw err;
    });
  }

  return dbReady;
}

function requireEnv() {
  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
    throw new Error("ADMIN_USERNAME and ADMIN_PASSWORD must be set in Vercel Environment Variables.");
  }

  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
}

function sign(value) {
  return crypto
    .createHmac("sha256", process.env.SESSION_SECRET)
    .update(value)
    .digest("base64url");
}

function makeAdminToken() {
  const payload = Buffer.from(JSON.stringify({
    admin: true,
    exp: Date.now() + 8 * 60 * 60 * 1000
  })).toString("base64url");

  return `${payload}.${sign(payload)}`;
}

function isAdminToken(token) {
  try {
    if (!token) return false;

    const [payload, signature] = token.split(".");
    const expected = sign(payload);
    const a = Buffer.from(signature || "");
    const b = Buffer.from(expected);

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }

    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return data.admin === true && data.exp > Date.now();
  } catch {
    return false;
  }
}

function getCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .filter(Boolean)
      .map(part => {
        const i = part.indexOf("=");
        return [
          part.slice(0, i).trim(),
          decodeURIComponent(part.slice(i + 1).trim())
        ];
      })
  );
}

function adminOnly(req, res, next) {
  if (!isAdminToken(getCookies(req).papernest_admin)) {
    return res.status(401).json({ error: "Please log in as admin." });
  }
  next();
}

function cookieOptions() {
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${8 * 60 * 60}${isProd ? "; Secure" : ""}`;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG or WEBP images are allowed."));
    }
    cb(null, true);
  }
});

async function saveImage(file, folder) {
  if (!file) return null;

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("BLOB_READ_WRITE_TOKEN is missing. Add the Vercel Blob token in Environment Variables.");
  }

  const ext = file.mimetype === "image/png"
    ? "png"
    : file.mimetype === "image/webp"
      ? "webp"
      : "jpg";

  const filename = `${folder}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${ext}`;

  const result = await put(filename, file.buffer, {
    access: "public",
    contentType: file.mimetype,
    addRandomSuffix: false
  });

  return result.url;
}

function asyncRoute(fn) {
  return (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);
}

// Health check
app.get("/api/health", asyncRoute(async (_req, res) => {
  await ensureDb();
  await getPool().query("SELECT 1");
  res.json({ ok: true, service: "PaperNest API", database: "connected" });
}));

// Public products
app.get("/api/products", asyncRoute(async (_req, res) => {
  await ensureDb();
  const { rows } = await getPool().query(
    "SELECT id,name,description,price,category,image_url FROM products WHERE active=true ORDER BY id"
  );
  res.json(rows);
}));

// Public store settings
app.get("/api/store-settings", asyncRoute(async (_req, res) => {
  await ensureDb();
  const { rows } = await getPool().query(
    "SELECT key,value FROM settings WHERE key IN ('upi_id','qr_image')"
  );
  const values = Object.fromEntries(rows.map(row => [row.key, row.value]));
  res.json({
    upi_id: values.upi_id || "",
    qr_image: values.qr_image || ""
  });
}));

// Submit customer order
app.post("/api/orders", upload.single("paymentScreenshot"), asyncRoute(async (req, res) => {
  await ensureDb();

  const { customerName, phone, address, items, utr } = req.body || {};

  if (!customerName?.trim() || !phone?.trim() || !address?.trim() ||
      !utr?.trim() || !req.file) {
    return res.status(400).json({
      error: "Please complete all details and upload the payment screenshot."
    });
  }

  let cart;
  try {
    cart = JSON.parse(items || "[]");
  } catch {
    return res.status(400).json({ error: "Invalid cart data." });
  }

  if (!Array.isArray(cart) || !cart.length || cart.length > 50) {
    return res.status(400).json({ error: "Your cart is empty or invalid." });
  }

  const ids = [...new Set(
    cart.map(line => Number(line.id)).filter(Number.isInteger)
  )];

  if (!ids.length) {
    return res.status(400).json({ error: "Invalid products in cart." });
  }

  const { rows: products } = await getPool().query(
    "SELECT id,name,price FROM products WHERE active=true AND id=ANY($1::int[])",
    [ids]
  );

  const byId = new Map(products.map(product => [product.id, product]));
  let subtotal = 0;
  const cleanItems = [];

  for (const line of cart) {
    const product = byId.get(Number(line.id));
    const quantity = Math.max(
      1,
      Math.min(100, Number.parseInt(line.quantity, 10) || 1)
    );

    if (!product) {
      return res.status(400).json({ error: "A product in your cart is unavailable." });
    }

    subtotal += product.price * quantity;
    cleanItems.push({
      id: product.id,
      name: product.name,
      price: product.price,
      quantity
    });
  }

  if (subtotal < 7999) {
    return res.status(400).json({ error: "Minimum order value is ₹7,999." });
  }

  const paymentImage = await saveImage(req.file, "payment-screenshots");

  const result = await getPool().query(
    `INSERT INTO orders(customer_name,phone,address,items,subtotal,utr,payment_image)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      customerName.trim().slice(0, 120),
      phone.trim().slice(0, 30),
      address.trim().slice(0, 1000),
      JSON.stringify(cleanItems),
      subtotal,
      utr.trim().slice(0, 120),
      paymentImage
    ]
  );

  res.status(201).json({
    message: "Order submitted. Payment will be checked manually.",
    orderId: result.rows[0].id
  });
}));

// Admin login
app.post("/api/admin/login", asyncRoute(async (req, res) => {
  requireEnv();

  const { username, password } = req.body || {};
  const validUser =
    typeof username === "string" &&
    username === process.env.ADMIN_USERNAME;

  const configured = process.env.ADMIN_PASSWORD;
  let validPassword = false;

  if (typeof password === "string" && password.length <= 200) {
    if (/^\$2[aby]\$/.test(configured)) {
      validPassword = await bcrypt.compare(password, configured);
    } else {
      const a = Buffer.from(password);
      const b = Buffer.from(configured);
      validPassword =
        a.length === b.length && crypto.timingSafeEqual(a, b);
    }
  }

  if (!validUser || !validPassword) {
    return res.status(401).json({
      error: "Incorrect username or password."
    });
  }

  res.setHeader(
    "Set-Cookie",
    `papernest_admin=${encodeURIComponent(makeAdminToken())}; ${cookieOptions()}`
  );

  res.json({ message: "Logged in." });
}));

// Admin logout
app.post("/api/admin/logout", (_req, res) => {
  res.setHeader(
    "Set-Cookie",
    `papernest_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isProd ? "; Secure" : ""}`
  );
  res.json({ message: "Logged out." });
});

// Check admin login
app.get("/api/admin/me", (req, res) => {
  res.json({
    loggedIn: isAdminToken(getCookies(req).papernest_admin)
  });
});

// Admin orders
app.get("/api/admin/orders", adminOnly, asyncRoute(async (_req, res) => {
  await ensureDb();
  const { rows } = await getPool().query(
    "SELECT * FROM orders ORDER BY created_at DESC LIMIT 500"
  );
  res.json(rows);
}));

// Update order status
app.patch("/api/admin/orders/:id", adminOnly, asyncRoute(async (req, res) => {
  await ensureDb();

  const { status } = req.body || {};

  if (!["verified", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Invalid status." });
  }

  const { rows } = await getPool().query(
    "UPDATE orders SET status=$1 WHERE id=$2 RETURNING id,status",
    [status, req.params.id]
  );

  if (!rows.length) {
    return res.status(404).json({ error: "Order not found." });
  }

  res.json(rows[0]);
}));

// Save payment settings and optional QR image
app.post("/api/admin/settings", adminOnly, upload.single("qrImage"), asyncRoute(async (req, res) => {
  await ensureDb();

  const upiId = String(req.body.upiId || "").trim().slice(0, 120);
  const db = getPool();

  await db.query(
    "INSERT INTO settings(key,value) VALUES('upi_id',$1) ON CONFLICT(key) DO UPDATE SET value=$1",
    [upiId]
  );

  if (req.file) {
    const imageUrl = await saveImage(req.file, "payment-qr");
    await db.query(
      "INSERT INTO settings(key,value) VALUES('qr_image',$1) ON CONFLICT(key) DO UPDATE SET value=$1",
      [imageUrl]
    );
  }

  res.json({ message: "Payment settings saved." });
}));

// Add product with optional image upload
app.post("/api/admin/products", adminOnly, upload.single("productImage"), asyncRoute(async (req, res) => {
  await ensureDb();

  const {
    name,
    description = "",
    price,
    category = "Stationery",
    image_url = ""
  } = req.body || {};

  const productName = String(name || "").trim();
  const amount = Number(price);

  if (!productName || !Number.isSafeInteger(amount) || amount < 0) {
    return res.status(400).json({
      error: "Enter a product name and valid whole-number price."
    });
  }

  let imageUrl = String(image_url).trim();

  if (req.file) {
    imageUrl = await saveImage(req.file, "product-images");
  }

  const { rows } = await getPool().query(
    `INSERT INTO products(name,description,price,category,image_url)
     VALUES($1,$2,$3,$4,$5) RETURNING *`,
    [
      productName.slice(0, 160),
      String(description).slice(0, 2000),
      amount,
      String(category).slice(0, 100),
      imageUrl.slice(0, 2000)
    ]
  );

  res.status(201).json(rows[0]);
}));

// Update existing product with optional image upload
app.patch("/api/admin/products/:id", adminOnly, upload.single("productImage"), asyncRoute(async (req, res) => {
  await ensureDb();

  const productId = Number(req.params.id);

  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: "Invalid product ID." });
  }

  const {
    name,
    description = "",
    price,
    category = "Stationery",
    image_url
  } = req.body || {};

  const productName = String(name || "").trim();
  const amount = Number(price);

  if (!productName || !Number.isSafeInteger(amount) || amount < 0) {
    return res.status(400).json({
      error: "Enter a product name and valid whole-number price."
    });
  }

  const existing = await getPool().query(
    "SELECT image_url FROM products WHERE id=$1",
    [productId]
  );

  if (!existing.rows.length) {
    return res.status(404).json({ error: "Product not found." });
  }

  let imageUrl = existing.rows[0].image_url || "";

  if (req.file) {
    imageUrl = await saveImage(req.file, "product-images");
  } else if (image_url !== undefined) {
    imageUrl = String(image_url).trim();
  }

  const { rows } = await getPool().query(
    `UPDATE products
     SET name=$1, description=$2, price=$3,
         category=$4, image_url=$5
     WHERE id=$6
     RETURNING *`,
    [
      productName.slice(0, 160),
      String(description).slice(0, 2000),
      amount,
      String(category).slice(0, 100),
      imageUrl.slice(0, 2000),
      productId
    ]
  );

  res.json(rows[0]);
}));

// Delete product (soft delete)
app.delete("/api/admin/products/:id", adminOnly, asyncRoute(async (req, res) => {
  await ensureDb();

  const productId = Number(req.params.id);

  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: "Invalid product ID." });
  }

  const { rows } = await getPool().query(
    "UPDATE products SET active=false WHERE id=$1 RETURNING id",
    [productId]
  );

  if (!rows.length) {
    return res.status(404).json({ error: "Product not found." });
  }

  res.json({
    success: true,
    message: "Product removed successfully."
  });
}));

// Activate or deactivate product
app.patch("/api/admin/products/:id/toggle", adminOnly, asyncRoute(async (req, res) => {
  await ensureDb();

  const { rows } = await getPool().query(
    "UPDATE products SET active=NOT active WHERE id=$1 RETURNING id,active",
    [req.params.id]
  );

  if (!rows.length) {
    return res.status(404).json({ error: "Product not found." });
  }

  res.json(rows[0]);
}));

// Central error handler
app.use((err, _req, res, _next) => {
  console.error("PaperNest request error:", err);

  const message = err.code === "LIMIT_FILE_SIZE"
    ? "Image must be 5 MB or smaller."
    : (err.message || "Something went wrong.");

  res.status(err.statusCode || 400).json({ error: message });
});

// Local development only
if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`PaperNest running at http://localhost:${port}`);
  });
}

module.exports = app;
