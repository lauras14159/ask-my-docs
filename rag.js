import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Use the number you found when you tested good vs. bad questions
const MIN_SIMILARITY = Number(process.env.MIN_SIMILARITY ?? 0.6);

export async function answerQuestion(question, owner = null) {
  // 1. Fingerprint the question
  const emb = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: question,
    config: { outputDimensionality: 768, taskType: "RETRIEVAL_QUERY" },
  });

  // 2. The librarian finds the closest chunks
  const { data: matches, error } = await supabase.rpc("match_chunks", {
    query_embedding: emb.embeddings[0].values,
    match_count: 4,
    filter_owner: owner,
  });
  if (error) throw error;

  // 3. Nothing good found? Don't even ask Gemini
  if (!matches.length || matches[0].similarity < MIN_SIMILARITY) {
    return {
      answer: "I couldn't find that in the documents.",
      sources: [],
      found: false,
      topSimilarity: matches[0]?.similarity ?? null,
    };
  }

  // 4. Let Gemini answer from only those chunks
  const context = matches
    .map((m, i) => `[${i + 1}] (page ${m.page ?? "?"}) ${m.content}`)
    .join("\n\n");

  const prompt = `Answer the question using ONLY the context below.
If the answer is not in the context, say: "I couldn't find that in the documents."
Cite sources like [1, page 3].

CONTEXT:
${context}

QUESTION: ${question}`;

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL,
    contents: prompt,
  });

  return {
    answer: response.text,
    sources: matches.map((m) => ({
      source: m.source,
      page: m.page,
      similarity: Number(m.similarity.toFixed(2)),
      text: m.content.slice(0, 200),
    })),
    found: true,
    topSimilarity: matches[0].similarity,
  };
}
