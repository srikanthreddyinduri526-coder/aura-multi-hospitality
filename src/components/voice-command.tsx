"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Mic, MicOff, Send, TriangleAlert, X } from "lucide-react";
import type { Permission } from "@/lib/permissions";
import { parseVoiceCommand, voiceShortcutsFor } from "@/lib/voice-commands";

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type RecognitionCtor = new () => SpeechRecognitionLike;

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function getSpeechCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceCommandControl({ perms }: { perms: Permission[] }) {
  const router = useRouter();
  const permSet = useMemo(() => new Set<Permission>(perms), [perms]);
  const shortcuts = useMemo(() => voiceShortcutsFor(permSet), [permSet]);

  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [dictationMode, setDictationMode] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err" | "info"; text: string } | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const lastFocusRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // Track the last focused form field outside the voice popover so dictation targets it reliably.
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (
        (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && ["text", "search", "tel", "number"].includes(t.type))) &&
        !t.closest("[data-voice-panel]")
      ) {
        lastFocusRef.current = t;
      }
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const execute = useCallback(
    (text: string, forceDictate = false) => {
      const normalized = forceDictate && !/^(dictate|note|write|append)\b/i.test(text) ? `dictate ${text}` : text;
      const action = parseVoiceCommand(normalized, permSet);

      if (action.type === "NAVIGATE") {
        setFeedback({ tone: "ok", text: `Opening ${action.label}…` });
        router.push(action.href);
        setOpen(false);
        return;
      }

      if (action.type === "DICTATE") {
        const target =
          lastFocusRef.current && document.contains(lastFocusRef.current)
            ? lastFocusRef.current
            : (document.querySelector("main textarea:not([readonly]):not([disabled])") as HTMLTextAreaElement | null);
        if (!target) {
          setFeedback({ tone: "err", text: "Focus a note, findings, or text field before dictating." });
          return;
        }
        const nextVal = target.value ? `${target.value.replace(/\s+$/, "")} ${action.text}` : action.text;
        setNativeValue(target, nextVal);
        target.focus();
        setFeedback({ tone: "ok", text: `Inserted into ${target.getAttribute("name") ?? "field"}: "${action.text}"` });
        return;
      }

      if (action.type === "FILL_VITALS") {
        let filled = 0;
        for (const [field, val] of Object.entries(action.vitals)) {
          if (!val) continue;
          const input = document.querySelector(`main input[name="${field}"]`) as HTMLInputElement | null;
          if (input) {
            setNativeValue(input, val);
            filled += 1;
          }
        }
        if (filled === 0) {
          setFeedback({ tone: "info", text: `Parsed vitals (${action.summary}). Open the patient chart Vitals tab to apply them.` });
        } else {
          setFeedback({ tone: "ok", text: `Populated ${filled} vital sign(s): ${action.summary}. Review and click Save vitals.` });
        }
        return;
      }

      if (action.type === "HELP") {
        setFeedback({ tone: "info", text: "Tap any role command below or speak a command like 'Find patient Sharma'." });
        return;
      }

      if (action.type === "DENIED") {
        setFeedback({ tone: "err", text: action.reason });
        return;
      }

      setFeedback({ tone: "err", text: `Did not recognize "${action.transcript}". Try one of the commands below.` });
    },
    [permSet, router],
  );

  const stopListening = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setFeedback({
        tone: "err",
        text: "Browser microphone speech recognition is unavailable here. Type a command below or tap a quick command.",
      });
      return;
    }
    stopListening();
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let finalStr = "";
      let interimStr = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const text = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalStr += text;
        else interimStr += text;
      }
      const combined = (finalStr || interimStr).trim();
      setTranscript(combined);
      if (finalStr.trim()) {
        setListening(false);
        execute(finalStr.trim(), dictationMode);
      }
    };
    rec.onerror = (e) => {
      setListening(false);
      setFeedback({ tone: "err", text: `Microphone error (${e.error}). You can still type commands below.` });
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setFeedback(null);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [dictationMode, execute, stopListening]);

  // Keyboard shortcut Alt+V to toggle Voice Assistant
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!permSet.has("voice.command")) return null;

  return (
    <div className="relative" data-voice-panel>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Voice commands (Alt+V)"
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm font-medium transition ${
          listening
            ? "border-brick-300 bg-brick-50 text-brick-800"
            : open
              ? "border-spruce-600 bg-spruce-50 text-spruce-800"
              : "border-line bg-paper text-ink-soft hover:bg-stone-100"
        }`}
      >
        <Mic className={`size-4 ${listening ? "animate-pulse text-brick-600" : "text-spruce-700"}`} aria-hidden />
        <span className="hidden sm:inline">{listening ? "Listening…" : "Voice"}</span>
        <kbd className="hidden rounded border border-line bg-white px-1 text-[0.65rem] text-muted lg:inline">Alt+V</kbd>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Staff voice commands"
          className="fixed right-4 top-16 z-50 w-[min(26rem,calc(100vw-2rem))] rounded-md border border-line-strong bg-white p-4 shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-line pb-2">
            <div>
              <p className="text-sm font-semibold text-ink">Staff Voice Assistant</p>
              <p className="text-xs text-muted">Role-scoped navigation, vitals &amp; note dictation</p>
            </div>
            <button type="button" onClick={() => { stopListening(); setOpen(false); }} className="rounded p-1 text-muted hover:bg-stone-100" aria-label="Close voice panel">
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-white ${
                listening ? "bg-brick-600 hover:bg-brick-700" : "bg-spruce-700 hover:bg-spruce-800"
              }`}
            >
              {listening ? <MicOff className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
              {listening ? "Stop listening" : dictationMode ? "Speak to dictate" : "Start voice command"}
            </button>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line px-2.5 py-2 text-xs font-medium text-ink-soft">
              <input
                type="checkbox"
                checked={dictationMode}
                onChange={(e) => setDictationMode(e.target.checked)}
                className="accent-spruce-700"
              />
              Dictate
            </label>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (transcript.trim()) execute(transcript, dictationMode);
            }}
            className="mt-2 flex gap-1.5"
          >
            <input
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={dictationMode ? "Dictation text…" : "Type or speak command (e.g. Find patient Sharma)"}
              className="h-9 flex-1 rounded-md border border-line-strong bg-paper px-2.5 text-sm"
              aria-label="Voice command transcript"
            />
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1 rounded-md border border-line-strong bg-white px-2.5 text-sm font-medium text-ink hover:bg-stone-50"
              aria-label="Run command"
            >
              <Send className="size-3.5" aria-hidden />
            </button>
          </form>

          {feedback && (
            <div
              role="status"
              className={`mt-2.5 flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs ${
                feedback.tone === "err"
                  ? "border-brick-200 bg-brick-50 text-brick-800"
                  : feedback.tone === "ok"
                    ? "border-spruce-200 bg-spruce-50 text-spruce-800"
                    : "border-sky-200 bg-sky-50 text-sky-900"
              }`}
            >
              {feedback.tone === "err" ? (
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              ) : (
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="mt-3 border-t border-line pt-2.5">
            <p className="mb-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-muted">Commands for your role</p>
            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
              {shortcuts.map((s) => (
                <button
                  key={s.command}
                  type="button"
                  title={s.description}
                  onClick={() => {
                    setTranscript(s.command);
                    execute(s.command, false);
                  }}
                  className="rounded-sm border border-line bg-paper px-2 py-1 text-left text-xs text-ink-soft hover:border-spruce-400 hover:bg-spruce-50 hover:text-spruce-900"
                >
                  {s.command}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
