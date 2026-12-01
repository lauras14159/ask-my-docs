import { createClient } from "@supabase/supabase-js";
import express from "express";
import cors from "cors";
import multer from "multer";
import path from "node:path";
import rateLimit from "express-rate-limit";
import { answerQuestion } from "./rag.js";
import { ingestPdf, cleanupOldUploads, UserError } from "./ingest-lib.js";

const app = express();
app.set("trust proxy", 1); // so rate limiting sees each visitor, not Render's proxy

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const allowed = (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173").split(
  ",",
);
app.use(cors({ origin: allowed }));
app.use(express.json());

// --- Speed limits (per visitor IP) ---
const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10, // 10 questions per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many questions. Please wait a minute." },
});
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5, // 5 uploads per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many uploads. Please try again later." },
});

async function logQuestion(question, result) {
  const { error } = await supabase.from("question_log").insert({
    question: question.slice(0, 300),
    found: result.found,
    top_similarity: result.topSimilarity,
  });
  if (error) console.error("Log failed:", error.message);
}

// --- Uploads in memory, max 5 MB ---
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// The visitor's random ID, sent by the browser
function getOwner(req) {
  const id = req.get("x-session-id") ?? "";
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

app.get("/", (req, res) => res.send("Ask My Docs API is running ✅"));

app.get("/health", async (req, res) => {
  const { error } = await supabase.from("chunks").select("id").limit(1);
  if (error) return res.status(500).json({ ok: false });
  res.json({ ok: true });
});

app.post("/api/ask", askLimiter, async (req, res) => {
  const question = String(req.body?.question ?? "").trim();
  if (!question)
    return res.status(400).json({ error: "Please send a question." });
  if (question.length > 500) {
    return res
      .status(400)
      .json({ error: "Question is too long (max 500 characters)." });
  }

  try {
    const result = await answerQuestion(question, getOwner(req));
    logQuestion(question, result);
    res.json({ answer: result.answer, sources: result.sources });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

app.post(
  "/api/upload",
  uploadLimiter,
  upload.single("file"),
  async (req, res) => {
    const owner = getOwner(req);
    if (!owner) return res.status(400).json({ error: "Missing session ID." });

    const file = req.file;
    if (!file)
      return res.status(400).json({ error: "Please choose a PDF file." });

    // Check the real file type, not just the name
    if (file.buffer.subarray(0, 4).toString() !== "%PDF") {
      return res.status(400).json({ error: "That doesn't look like a PDF." });
    }

    try {
      const name = path.basename(file.originalname).slice(0, 80);
      const chunks = await ingestPdf(file.buffer, name, owner);
      res.json({ source: name, chunks });
    } catch (e) {
      if (e instanceof UserError)
        return res.status(400).json({ error: e.message });
      console.error(e);
      res
        .status(500)
        .json({ error: "Something went wrong. Please try again." });
    }
  },
);

// Catches broken JSON, oversized files, etc. without leaking file paths
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "That wasn't valid JSON." });
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is too big (max 5 MB)." });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
});

cleanupOldUploads();
setInterval(cleanupOldUploads, 60 * 60 * 1000);

const PORT = process.env.PORT ?? 3001;
app.listen(PORT, () => console.log(`API running on port ${PORT}`));
