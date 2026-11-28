import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";
import { extractText, getDocumentProxy } from "unpdf";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export class UserError extends Error {} // errors that are safe to show to the user

const MAX_PAGES = 30;
const MAX_CHUNKS = 150;

function split(text, size = 800, overlap = 100) {
  const out = [];
  for (let i = 0; i < text.length; i += size - overlap)
    out.push(text.slice(i, i + size));
  return out;
}

export async function ingestPdf(buffer, source, owner) {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch {
    throw new UserError("I couldn't read that PDF.");
  }
  if (pdf.numPages > MAX_PAGES) {
    throw new UserError(`That PDF is too long (max ${MAX_PAGES} pages).`);
  }

  const { text: pages } = await extractText(pdf, { mergePages: false });

  const chunks = [];
  pages.forEach((pageText, i) => {
    const clean = pageText.replace(/\s+/g, " ").trim();
    if (clean.length < 50) return;
    split(clean).forEach((content) => chunks.push({ content, page: i + 1 }));
  });

  if (chunks.length === 0) {
    throw new UserError(
      "I couldn't find readable text in that PDF. Scanned PDFs aren't supported.",
    );
  }
  if (chunks.length > MAX_CHUNKS) {
    throw new UserError("That document is too big for this demo.");
  }

  const rows = [];
  const BATCH = 50;
  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    const res = await ai.models.embedContent({
      model: "gemini-embedding-001",
      contents: batch.map((c) => c.content),
      config: { outputDimensionality: 768, taskType: "RETRIEVAL_DOCUMENT" },
    });
    batch.forEach((c, j) =>
      rows.push({
        source,
        page: c.page,
        content: c.content,
        owner,
        embedding: res.embeddings[j].values,
      }),
    );
  }

  // One upload per visitor: replace their previous one
  await supabase.from("chunks").delete().eq("owner", owner);
  const { error } = await supabase.from("chunks").insert(rows);
  if (error) throw error;
  return rows.length;
}

// Delete visitor uploads older than 24 hours
export async function cleanupOldUploads() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { error } = await supabase
    .from("chunks")
    .delete()
    .not("owner", "is", null)
    .lt("created_at", cutoff);
  if (error) console.error("Cleanup failed:", error.message);
}
