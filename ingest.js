import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const file = process.argv[2];
const text = fs.readFileSync(file, "utf-8");
const source = path.basename(file); // "sample.txt", no slash

// 1. Cut the document into chunks (one paragraph = one chunk)
const chunks = text
  .split(/\n\s*\n/)
  .map((c) => c.trim())
  .filter((c) => c.length > 0);
console.log(`Split into ${chunks.length} chunks`);

// 2. Turn every chunk into a fingerprint (embedding)
const res = await ai.models.embedContent({
  model: "gemini-embedding-001",
  contents: chunks,
  config: { outputDimensionality: 768, taskType: "RETRIEVAL_DOCUMENT" },
});

// 3. Remove old rows from the same file, so re-running doesn't create duplicates
await supabase.from("chunks").delete().eq("source", file);

// 4. Save chunks + fingerprints in Supabase
const rows = chunks.map((content, i) => ({
  source: file,
  content,
  embedding: res.embeddings[i].values,
}));
const { error } = await supabase.from("chunks").insert(rows);
if (error) throw error;

console.log(`Saved ${rows.length} chunks to Supabase`);
