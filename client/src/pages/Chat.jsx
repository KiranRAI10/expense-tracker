import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, Bot, Mic, MicOff, Trash2, Undo2 } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import { useAuth } from "../context/AuthContext";
import AmountText from "../components/chat/AmountText";
import DataBlock from "../components/chat/DataBlock";
import ActionCard from "../components/chat/ActionCard";

const STARTERS = [
  "How much did I spend this month?",
  "Biggest expenses this month",
  "Any unusual spending?",
  "How are my budgets doing?",
  "Add 25 for lunch",
  "What are my recurring payments?",
];

const MAX_SAVED = 60;
const YES = /^(yes|y|yeah|yep|yup|sure|ok|okay|confirm|do it|go ahead|please do)\b/i;
const NO = /^(no|n|nope|cancel|don'?t|stop|never ?mind)\b/i;

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const today = () => new Date().toISOString().slice(0, 10);

const Chat = () => {
  const { user } = useAuth();
  const storageKey = `chat:v1:${user?._id || user?.id || user?.email || "guest"}`;

  const [messages, setMessages] = useState([]);
  const [context, setContext] = useState(null);
  const [categories, setCategories] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [signals, setSignals] = useState({}); // messageId -> "confirm" counter
  const [listening, setListening] = useState(false);
  // which user's saved chat is currently in state; saving is skipped until it matches storageKey
  const [loadedKey, setLoadedKey] = useState(null);
  const loaded = loadedKey === storageKey;

  const endRef = useRef(null);
  const inputRef = useRef(null);
  const recogRef = useRef(null);
  const historyIdx = useRef(-1);

  const SpeechRecognition = useMemo(
    () => (typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null),
    []
  );

  // ---- load saved conversation + categories ----
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      // always replace what is on screen, so one account never sees (or saves over) another's chat
      // cards that were waiting for an answer last time are no longer safe to confirm
      setMessages(
        saved?.messages
          ? saved.messages.map((m) => (m.actionStatus === "pending" ? { ...m, actionStatus: "expired" } : m))
          : []
      );
      setContext(saved?.context || null);
    } catch {
      setMessages([]);
      setContext(null);
    }
    setLoadedKey(storageKey);
    api.get("/categories").then(({ data }) => setCategories(data)).catch(() => {});
  }, [storageKey]);

  // ---- save ----
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ messages: messages.slice(-MAX_SAVED), context }));
    } catch {
      /* storage full or blocked – chat still works */
    }
  }, [messages, context, loaded, storageKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  const addMessage = useCallback((msg) => setMessages((prev) => [...prev, { id: newId(), ...msg }]), []);
  const patchMessage = (id, patch) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  // ---- daily snapshot when the chat opens ----
  useEffect(() => {
    if (!loaded) return;
    const key = `${storageKey}:digest`;
    if (localStorage.getItem(key) === today()) return;
    api
      .get("/chat/digest")
      .then(({ data }) => {
        localStorage.setItem(key, today());
        if (!data.items?.length) return;
        addMessage({
          sender: "bot",
          text: "Here's what I noticed today:",
          data: { type: "insights", rows: data.items },
          suggestions: data.suggestions,
        });
      })
      .catch(() => {});
  }, [loaded, storageKey, addMessage]);

  const lastBotWithSuggestions = useMemo(() => {
    const last = messages[messages.length - 1];
    return last && last.sender === "bot" ? last : null;
  }, [messages]);

  const pendingCard = useMemo(
    () => [...messages].reverse().find((m) => m.action && m.actionStatus === "pending") || null,
    [messages]
  );

  const send = async (raw) => {
    const text = String(raw ?? input).trim();
    if (!text || loading) return;
    setInput("");
    historyIdx.current = -1;
    addMessage({ sender: "user", text });

    // "yes" / "no" answer the confirmation card that is open
    if (pendingCard && YES.test(text)) {
      setSignals((s) => ({ ...s, [pendingCard.id]: (s[pendingCard.id] || 0) + 1 }));
      return;
    }
    if (pendingCard && NO.test(text)) {
      patchMessage(pendingCard.id, { actionStatus: "cancelled" });
      addMessage({ sender: "bot", text: "Okay, I didn't change anything.", suggestions: STARTERS.slice(0, 3) });
      return;
    }

    setLoading(true);
    try {
      const { data } = await api.post("/chat", { message: text, context });
      setContext(data.context || null);
      addMessage({
        sender: "bot",
        text: data.response,
        data: data.data || null,
        suggestions: data.suggestions || [],
        action: data.action || null,
        actionStatus: data.action ? "pending" : null,
      });
    } catch {
      addMessage({ sender: "bot", text: "Sorry, I couldn't process that. Please try again.", suggestions: STARTERS.slice(0, 3) });
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const resolveCard = (msg, status, result) => {
    patchMessage(msg.id, { actionStatus: status });
    if (status === "done") {
      addMessage({
        sender: "bot",
        text: result.text,
        undoIds: result.undoIds || null,
        suggestions: ["How much did I spend this month?", "Show my recent transactions"],
      });
      setContext((c) => (c ? { ...c, pending: null } : c));
    }
  };

  const cancelCard = (msg) => {
    patchMessage(msg.id, { actionStatus: "cancelled" });
    addMessage({ sender: "bot", text: "Okay, I didn't change anything." });
  };

  const undo = async (msg) => {
    let remaining = [...msg.undoIds];
    try {
      for (const id of remaining) {
        await api.delete(`/transactions/${id}`);
        remaining = remaining.filter((x) => x !== id);
      }
      patchMessage(msg.id, { undoIds: null });
      addMessage({ sender: "bot", text: "Undone — those entries were removed." });
    } catch {
      // keep Undo for what is still there, so a retry doesn't re-delete entries that are already gone
      patchMessage(msg.id, { undoIds: remaining.length ? remaining : null });
      addMessage({
        sender: "bot",
        text: remaining.length
          ? `I could only undo part of that. ${remaining.length} ${remaining.length === 1 ? "entry is" : "entries are"} still there; try Undo again or delete from the Transactions page.`
          : "I couldn't undo that. You can delete it from the Transactions page.",
      });
    }
  };

  const clearChat = () => {
    setMessages([]);
    setContext(null);
    localStorage.removeItem(storageKey);
    localStorage.removeItem(`${storageKey}:digest`);
  };

  // ---- keyboard: ↑ recalls earlier messages ----
  const onKeyDown = (e) => {
    const mine = messages.filter((m) => m.sender === "user").map((m) => m.text);
    if (e.key === "ArrowUp" && mine.length && (input === "" || historyIdx.current >= 0)) {
      e.preventDefault();
      historyIdx.current = Math.min(historyIdx.current + 1, mine.length - 1);
      setInput(mine[mine.length - 1 - historyIdx.current]);
    } else if (e.key === "ArrowDown" && historyIdx.current >= 0) {
      e.preventDefault();
      historyIdx.current -= 1;
      setInput(historyIdx.current >= 0 ? mine[mine.length - 1 - historyIdx.current] : "");
    } else if (e.key === "Escape") {
      historyIdx.current = -1;
      setInput("");
    }
  };

  // ---- voice input (browser feature, no external service of ours) ----
  const toggleVoice = () => {
    if (!SpeechRecognition) return;
    if (listening) {
      recogRef.current?.stop();
      return;
    }
    const recog = new SpeechRecognition();
    recog.lang = navigator.language || "en-US";
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onresult = (e) => setInput(e.results[0][0].transcript);
    recog.onend = () => {
      setListening(false);
      inputRef.current?.focus();
    };
    recog.onerror = () => setListening(false);
    recogRef.current = recog;
    setListening(true);
    recog.start();
  };

  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 page-title">
              <Bot size={24} strokeWidth={1.75} /> Ledger Assistant
            </h1>
            <p className="mt-1 text-sm text-slate">
              Ask about your spending, budgets and goals — or tell me what to add. I only change things after you confirm.
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              className="flex shrink-0 items-center gap-1.5 rounded-md border border-ink/10 bg-white px-3 py-1.5 text-xs text-slate hover:text-ink"
            >
              <Trash2 size={13} /> Clear
            </button>
          )}
        </div>

        <div
          className="mb-4 h-[62vh] overflow-y-auto card p-4 shadow-sm"
          role="log"
          aria-live="polite"
          aria-label="Conversation"
        >
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="text-sm text-slate">Try one of these, or type your own question.</p>
              <div className="mt-4 flex max-w-xl flex-wrap justify-center gap-2">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-ledger/30 bg-ledger/5 px-3 py-1.5 text-xs text-ledger-dark hover:bg-ledger/10"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className={`mb-3 flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm ${
                  msg.sender === "user"
                    ? "bg-ledger text-white"
                    : "border border-ink/5 bg-paper-dim text-ink"
                }`}
              >
                <p className="whitespace-pre-wrap">
                  <AmountText text={msg.text} />
                </p>
                {msg.data && (
                  <div className="mt-3">
                    <DataBlock data={msg.data} />
                  </div>
                )}
                {msg.action && (
                  <ActionCard
                    action={msg.action}
                    categories={categories}
                    status={msg.actionStatus || "pending"}
                    signal={signals[msg.id] || 0}
                    onResolve={(status, result) => resolveCard(msg, status, result)}
                    onCancel={() => cancelCard(msg)}
                  />
                )}
                {msg.undoIds && (
                  <button
                    type="button"
                    onClick={() => undo(msg)}
                    className="mt-2 flex items-center gap-1 text-xs font-medium text-ledger-dark hover:underline"
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="mb-3 flex justify-start">
              <div className="flex items-center gap-1 rounded-2xl border border-ink/5 bg-paper-dim px-4 py-3" aria-label="Assistant is typing">
                {[0, 150, 300].map((d) => (
                  <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate" style={{ animationDelay: `${d}ms` }} />
                ))}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {lastBotWithSuggestions?.suggestions?.length > 0 && !loading && (
          <div className="mb-3 flex flex-wrap gap-2">
            {lastBotWithSuggestions.suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="rounded-full border border-ink/10 bg-white px-3 py-1.5 text-xs text-ink hover:border-ledger hover:text-ledger-dark"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="flex gap-2"
        >
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={listening ? "Listening…" : "Ask something, or try “lunch 12, taxi 8”"}
            disabled={loading}
            maxLength={500}
            aria-label="Message"
            className="flex-1 rounded-xl border border-ink/10 bg-paper px-4 py-3 text-ink transition-all placeholder:text-slate/50 focus:outline-none focus:ring-2 focus:ring-ledger disabled:opacity-60"
          />
          {SpeechRecognition && (
            <button
              type="button"
              onClick={toggleVoice}
              aria-label={listening ? "Stop listening" : "Speak your message"}
              className={`rounded-xl border px-3 py-3 ${listening ? "border-rust bg-rust/10 text-rust" : "border-ink/10 bg-white text-slate hover:text-ink"}`}
            >
              {listening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send"
            className="flex items-center gap-2 rounded-xl bg-ledger px-4 py-3 text-white transition-colors hover:bg-ledger/90 disabled:opacity-50"
          >
            <Send size={16} strokeWidth={1.75} />
          </button>
        </form>
        <p className="mt-3 text-xs text-slate/70">
          Tip: press ↑ to repeat an earlier question. Say “yes” or “no” to answer a confirmation.
        </p>
      </div>
    </Layout>
  );
};

export default Chat;
