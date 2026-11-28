import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const { count, error } = await supabase
  .from("chunks")
  .select("*", { count: "exact", head: true });

if (error) console.log("Supabase problem:", error.message);
else console.log("Supabase OK. Rows in chunks:", count);

try {
  const res = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: "hello world",
    config: { outputDimensionality: 768 },
  });
  console.log(
    "Gemini OK. Fingerprint length:",
    res.embeddings[0].values.length,
  );
} catch (e) {
  console.log("Gemini problem:", e.message);
}
