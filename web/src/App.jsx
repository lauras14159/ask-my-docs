import { useState, useRef, useEffect } from "react";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";
const MAX_MB = 5;

// A random ID for this visitor, remembered in the browser
function getSessionId() {
  try {
    let id = localStorage.getItem("sessionId");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("sessionId", id);
    }
    return id;
  } catch {
    return crypto.randomUUID(); // storage blocked: works, but resets on reload
  }
}

function getSavedDocName() {
  try {
    return localStorage.getItem("docName");
  } catch {
    return null;
  }
}

export default function App() {
  const [sessionId] = useState(getSessionId);
  const [docName, setDocName] = useState(getSavedDocName);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Hi! Ask me anything about the document, or upload your own PDF.",
      sources: [],
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, uploading]);

  function addAssistant(text, error = false) {
    setMessages((m) => [...m, { role: "assistant", text, error, sources: [] }]);
  }
  useEffect(() => {
    fetch(`${API_URL}/health`).catch(() => {});
  }, []);

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ""; // lets the user pick the same file again later
    if (!file || uploading) return;

    if (file.type !== "application/pdf") {
      return addAssistant("Please choose a PDF file.", true);
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      return addAssistant(`That file is too big (max ${MAX_MB} MB).`, true);
    }

    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);

      const res = await fetch(`${API_URL}/api/upload`, {
        method: "POST",
        headers: { "x-session-id": sessionId }, // no Content-Type: the browser sets it
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");

      setDocName(data.source);
      try {
        localStorage.setItem("docName", data.source);
      } catch {}
      addAssistant(`Done! I read "${data.source}". Ask me anything about it.`);
    } catch (err) {
      addAssistant(
        err instanceof TypeError
          ? "Can't reach the server. Is it running?"
          : err.message,
        true,
      );
    } finally {
      setUploading(false);
    }
  }

  async function send(e) {
    e.preventDefault();
    const question = input.trim();
    if (!question || loading || uploading) return;

    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch(`${API_URL}/api/ask`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-session-id": sessionId,
        },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Request failed");

      setMessages((m) => [
        ...m,
        { role: "assistant", text: data.answer, sources: data.sources ?? [] },
      ]);
    } catch (err) {
      addAssistant(
        err instanceof TypeError
          ? "Can't reach the server. Is it running?"
          : err.message,
        true,
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app">
      <header>
        <h1>Ask My Docs</h1>
        <p>Answers come only from the documents, with page references.</p>
      </header>

      <div className="doc-bar">
        <span>
          📄 Searching: demo document
          {docName ? ` + your upload (${docName})` : ""}
        </span>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? "Reading PDF…" : "Upload PDF"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          onChange={handleFile}
          hidden
        />
      </div>

      <div className="messages">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? "error" : ""}`}>
            {m.text}
            {m.sources?.length > 0 && (
              <details className="sources">
                <summary>Sources ({m.sources.length})</summary>
                {m.sources.map((s, j) => (
                  <div className="source" key={j}>
                    <strong>
                      {s.source}, page {s.page ?? "?"}
                    </strong>{" "}
                    (match {s.similarity})<div>{s.text}…</div>
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
        {uploading && <div className="msg assistant">Reading your PDF…</div>}
        {loading && <div className="msg assistant">Thinking…</div>}
        <div ref={bottomRef} />
      </div>

      <form className="input-row" onSubmit={send}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question…"
          maxLength={500}
        />
        <button type="submit" disabled={loading || uploading || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
