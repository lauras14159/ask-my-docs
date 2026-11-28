import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const question = process.argv.slice(2).join(" ");

// 1. Turn the question into a fingerprint
const emb = await ai.models.embedContent({
  model: "gemini-embedding-001",
  contents: question,
  config: { outputDimensionality: 768, taskType: "RETRIEVAL_QUERY" },
});

// 2. The librarian: find the 3 closest chunks
const { data: matches, error } = await supabase.rpc("match_chunks", {
  query_embedding: emb.embeddings[0].values,
  match_count: 3,
});
if (error) throw error;

const MIN_SIMILARITY = 0.6; // you'll tune this number

if (!matches.length || matches[0].similarity < MIN_SIMILARITY) {
  console.log("I couldn't find that in the documents.");
  process.exit(0);
}

console.log("\n--- The librarian found ---");
matches.forEach((m, i) =>
  console.log(
    `[${i + 1}] page ${m.page ?? "?"}, similarity ${m.similarity.toFixed(2)}: ${m.content.slice(0, 70)}...`,
  ),
);

// 3. Give ONLY those chunks to Gemini
const context = matches
  .map((m, i) => `[${i + 1}] (page ${m.page ?? "?"}) ${m.content}`)
  .join("\n\n");

const prompt = `Answer the question using ONLY the context below.
If the answer is not in the context, say: "I couldn't find that in the documents."
Cite the sources you used like [1].
Mention the page number with each citation, like [1, page 3].

CONTEXT:
${context}

QUESTION: ${question}`;

const response = await ai.models.generateContent({
  model: process.env.GEMINI_MODEL,
  contents: prompt,
});

console.log("\n--- Answer ---");
console.log(response.text);
