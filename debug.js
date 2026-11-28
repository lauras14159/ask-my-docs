import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
);

console.log("URL being used:", JSON.stringify(process.env.SUPABASE_URL));

const a = await supabase
  .from("chunks")
  .insert({ source: "debug", content: "hello" });
console.log("insert:", a.error ?? "OK");

const b = await supabase.from("chunks").delete().eq("source", "debug");
console.log("delete:", b.error ?? "OK");

const c = await supabase
  .from("chunks")
  .delete()
  .eq("source", "docs/sample.txt");
console.log("delete with a slash in the value:", c.error ?? "OK");
