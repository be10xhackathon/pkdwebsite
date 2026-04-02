import { useState, useRef, useEffect, type MouseEvent as ReactMouseEvent } from "react";
import { MessageCircle, X, Send, Bot, User, Paperclip, Mic, MicOff, Volume2, Square, ShieldCheck, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import ReactMarkdown from "react-markdown";
import { toast } from "@/hooks/use-toast";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

type Message = { role: "user" | "assistant"; content: string };
type Attachment = {
  name: string;
  mime: string;
  size: number;
  content: string;
  base64?: string;
};
type ChatApiResponse = { content?: string; mode?: string; model?: string; offline?: boolean };
type ChatDiagResponse = {
  diag?: boolean;
  mode?: string;
  gemini_model?: string;
  gemini_key_detected?: boolean;
  openai_key_detected?: boolean;
};
type RecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const QUICK_PROMPTS = [
  "How many OPD today?",
  "How many OPD this month?",
  "How many OPD for Dr. Jayalakshmi today?",
  "How many IPD admitted today?",
  "How many IPD discharged today?",
  "How many appointments today?",
  "How many appointments this month?",
  "Bills for today",
  "Bills for this month",
  "How many unpaid bills today?",
  "Doctor-wise OPD count for today",
  "Doctor-wise IPD count for today",
  "Total patients registered today",
  "Total patients registered this month",
  "Analyze attached report/prescription and summarize key findings, abnormal values, and next steps.",
];

async function extractPdfText(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  let pdf: any = null;
  try {
    // Primary path: disable worker for better compatibility on restricted hosting/runtime.
    const loadingTaskNoWorker = getDocument({
      data: arrayBuffer,
      disableWorker: true,
      useSystemFonts: true,
    } as any);
    pdf = await loadingTaskNoWorker.promise;
  } catch {
    // Fallback path: default worker-backed load.
    const loadingTask = getDocument({ data: arrayBuffer });
    pdf = await loadingTask.promise;
  }
  const maxPages = Math.min(pdf.numPages, 10);
  const lines: string[] = [];
  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const text = await page.getTextContent();
    const chunks = text.items
      .map((item: any) => String(item?.str ?? "").trim())
      .filter((v: string) => v.length > 0);
    if (chunks.length > 0) lines.push(chunks.join(" "));
    if (lines.join("\n").length > 12000) break;
  }
  const out = lines.join("\n").trim();
  return out.slice(0, 12000);
}

async function renderPdfFirstPageAsPngBase64(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  let pdf: any = null;
  try {
    const loadingTaskNoWorker = getDocument({
      data: arrayBuffer,
      disableWorker: true,
      useSystemFonts: true,
    } as any);
    pdf = await loadingTaskNoWorker.promise;
  } catch {
    const loadingTask = getDocument({ data: arrayBuffer });
    pdf = await loadingTask.promise;
  }
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL("image/png");
  return dataUrl.includes(",") ? dataUrl.split(",")[1] : "";
}

export function MedicalChatbot() {
  const CHAT_WIDTH = 420;
  const CHAT_HEIGHT = 560;
  const CHAT_MARGIN = 16;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [backendMode, setBackendMode] = useState("unknown");
  const [chatPos, setChatPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<RecognitionInstance | null>(null);
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const speechSupported =
    typeof window !== "undefined" &&
    !!(window as any).SpeechRecognition ||
    !!(window as any).webkitSpeechRecognition;

  useEffect(() => {
    const Ctor = ((window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition) as (new () => RecognitionInstance) | undefined;
    if (!Ctor) return;
    const recognition = new Ctor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) setInput((prev) => `${prev}${prev ? " " : ""}${transcript}`.trim());
    };
    recognition.onerror = () => {
      setIsListening(false);
      toast({ title: "Voice input failed", description: "Could not capture speech." });
    };
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    return () => recognition.stop();
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const clampPosition = (x: number, y: number) => {
    const maxX = Math.max(CHAT_MARGIN, window.innerWidth - CHAT_WIDTH - CHAT_MARGIN);
    const maxY = Math.max(CHAT_MARGIN, window.innerHeight - CHAT_HEIGHT - CHAT_MARGIN);
    return {
      x: Math.min(Math.max(CHAT_MARGIN, x), maxX),
      y: Math.min(Math.max(CHAT_MARGIN, y), maxY),
    };
  };

  useEffect(() => {
    if (!open) return;
    if (chatPos) return;
    const initial = clampPosition(window.innerWidth - CHAT_WIDTH - 24, window.innerHeight - CHAT_HEIGHT - 96);
    setChatPos(initial);
  }, [open, chatPos]);

  useEffect(() => {
    const onResize = () => {
      setChatPos((prev) => {
        if (!prev) return prev;
        return clampPosition(prev.x, prev.y);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleDragStart = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = (e.currentTarget.parentElement as HTMLDivElement | null)?.getBoundingClientRect();
    if (!rect) return;
    setIsDragging(true);
    dragOffsetRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      const next = clampPosition(e.clientX - dragOffsetRef.current.x, e.clientY - dragOffsetRef.current.y);
      setChatPos(next);
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isDragging]);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || isLoading) return;

    const userMsg: Message = { role: "user", content: text };
    const newMessages = [...messages, userMsg];
    const contextPrefix = attachment?.content
      ? `Use this uploaded file context if relevant:\nFile: ${attachment.name}\n\n${attachment.content}`
      : null;
    const requestMessages = contextPrefix
      ? [{ role: "user", content: contextPrefix }, ...newMessages]
      : newMessages;
    setMessages(newMessages);
    setInput("");
    setIsLoading(true);

    let assistantSoFar = "";

    try {
      const payload = {
        question: text,
        messages: requestMessages,
        attachment: attachment
          ? {
              name: attachment.name,
              mime: attachment.mime,
              size: attachment.size,
              text: attachment.content || "",
              base64: attachment.base64 || "",
            }
          : null,
      };
      const respRaw = await fetch("/api/medical-chat-v2.php", {
        method: "POST",
        headers: {
          "Content-Type": "application/json;charset=UTF-8",
        },
        body: JSON.stringify(payload),
      });
      const resp = (await respRaw.json().catch(() => ({}))) as ChatApiResponse;
      if (!respRaw.ok) {
        throw new Error((resp as any)?.message || `Request failed with status ${respRaw.status}`);
      }
      assistantSoFar = String(resp?.content || "").trim() || "No response.";
      if (resp?.mode) {
        setBackendMode(String(resp.mode));
      } else if (resp?.offline) {
        setBackendMode("offline");
      } else {
        setBackendMode("unknown");
      }
      setMessages((prev) => [...prev, { role: "assistant", content: assistantSoFar }]);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `Sorry, something went wrong: ${e.message}` },
      ]);
      setBackendMode("error");
    } finally {
      setIsLoading(false);
    }
  };

  const toggleMic = () => {
    const rec = recognitionRef.current;
    if (!rec) {
      toast({ title: "Not supported", description: "Speech recognition is not available in this browser." });
      return;
    }
    if (isListening) {
      rec.stop();
      return;
    }
    setIsListening(true);
    rec.start();
  };

  const checkAiStatus = async () => {
    try {
      const respRaw = await fetch("/api/medical-chat-v2.php?diag=status", { method: "GET" });
      const resp = (await respRaw.json().catch(() => ({}))) as ChatDiagResponse;
      if (!respRaw.ok) throw new Error(`Status ${respRaw.status}`);
      const mode = String(resp.mode || "unknown");
      const geminiDetected = !!resp.gemini_key_detected;
      const openaiDetected = !!resp.openai_key_detected;
      const geminiModel = String(resp.gemini_model || "n/a");
      setBackendMode(mode);
      toast({
        title: "AI Status",
        description: `Mode: ${mode} | Gemini key: ${geminiDetected ? "Yes" : "No"} | OpenAI key: ${openaiDetected ? "Yes" : "No"} | Model: ${geminiModel}`,
      });
    } catch (e: any) {
      toast({
        title: "AI Status failed",
        description: String(e?.message || "Unable to read AI diagnostics."),
        variant: "destructive",
      });
    }
  };

  const speakText = (text: string) => {
    if (!("speechSynthesis" in window)) {
      toast({ title: "Not supported", description: "Text-to-speech is not available in this browser." });
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[#*_`>-]/g, " ").replace(/\s+/g, " ").trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  };

  const handleAttachFile = async (file: File) => {
    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast({ title: "File too large", description: "Please upload a file up to 5 MB.", variant: "destructive" });
      return;
    }
    try {
      const mime = file.type || "application/octet-stream";
      const asDataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ""));
        fr.onerror = () => reject(new Error("read_failed"));
        fr.readAsDataURL(file);
      });
      const base64 = asDataUrl.includes(",") ? asDataUrl.split(",")[1] : "";
      let uploadBase64 = base64;
      let uploadMime = mime;
      let uploadName = file.name;

      let content = "";
      const likelyText =
        mime.startsWith("text/") ||
        /\.(txt|md|csv|json|xml|html|log|ts|tsx|js|jsx|py|java)$/i.test(file.name);
      if (likelyText) {
        const raw = await file.text();
        content = raw.slice(0, 12000);
      } else if (mime === "application/pdf" || /\.pdf$/i.test(file.name)) {
        try {
          content = await extractPdfText(file);
          if (!content) {
            const pngBase64 = await renderPdfFirstPageAsPngBase64(file);
            if (pngBase64) {
              uploadBase64 = pngBase64;
              uploadMime = "image/png";
              uploadName = file.name.replace(/\.pdf$/i, "") + "-page1.png";
            }
          }
        } catch {
          content = "";
        }
      }

      setAttachment({ name: uploadName, mime: uploadMime, size: file.size, content, base64: uploadBase64 });
      toast({
        title: "File attached",
        description:
          content.trim().length > 0
            ? `${file.name} is ready for report/prescription analysis.`
            : `${file.name} attached. PDF was converted for AI analysis.`,
      });
    } catch {
      toast({ title: "Unsupported file", description: "Could not read this file.", variant: "destructive" });
    }
  };

  return (
    <>
      {/* FAB */}
      <button
        onClick={() => setOpen(!open)}
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-transparent text-primary shadow-none hover:opacity-90 transition-all"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>

      {/* Chat Window */}
      {open && (
        <div
          className="fixed z-50 flex h-[560px] w-[420px] flex-col rounded-2xl border border-slate-300 bg-card shadow-2xl overflow-hidden animate-in slide-in-from-bottom-4"
          style={{
            left: chatPos?.x ?? Math.max(CHAT_MARGIN, window.innerWidth - CHAT_WIDTH - 24),
            top: chatPos?.y ?? Math.max(CHAT_MARGIN, window.innerHeight - CHAT_HEIGHT - 96),
          }}
        >
          {/* Header */}
          <div
            className={`border-b bg-slate-800 px-4 py-3 text-slate-50 select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
            onMouseDown={handleDragStart}
            title="Drag to move"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-cyan-100/15 ring-1 ring-cyan-200/30">
                <Stethoscope className="h-5 w-5 text-cyan-100" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">Clinical AI Assistant</p>
                <p className="text-xs text-slate-300">Evidence-oriented support for OPD/IPD workflows</p>
              </div>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={checkAiStatus}
                className="ml-auto rounded-md border border-slate-500/60 bg-slate-700 px-2 py-1 text-[10px] font-medium text-slate-100 hover:bg-slate-600"
                title="Check AI key/mode status"
              >
                AI Status
              </button>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>For clinical support only. Not a replacement for physician judgment. Mode: {backendMode}</span>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="flex flex-col items-start justify-center h-full rounded-xl border bg-slate-50 p-4 text-slate-700">
                <div className="mb-2 flex items-center gap-2">
                  <Bot className="h-5 w-5 text-slate-600" />
                  <p className="text-sm font-semibold">Start a clinical conversation</p>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  You can ask for differential pointers, care plan drafts, discharge summary structure,
                  and medication counseling templates.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setInput(prompt)}
                      className="rounded-full border border-slate-300 bg-white px-3 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
                    <Bot className="h-4 w-4 text-primary" />
                  </div>
                )}
                <div
                  className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-muted text-foreground rounded-bl-md"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <div className="space-y-2">
                      <div className="prose prose-sm max-w-none dark:prose-invert [&>p]:m-0 [&>ul]:m-0 [&>ol]:m-0">
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => speakText(msg.content)}
                      >
                        <Volume2 className="h-3.5 w-3.5 mr-1" />
                        Speak
                      </Button>
                      {i === messages.length - 1 && (
                        <div className="rounded-lg border bg-background/60 p-2">
                          <p className="mb-1 text-[11px] font-medium text-muted-foreground">Common prompts</p>
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_PROMPTS.map((prompt) => (
                              <button
                                key={`after-reply-${prompt}`}
                                type="button"
                                onClick={() => setInput(prompt)}
                                className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[10px] text-slate-700 hover:bg-slate-100"
                              >
                                {prompt}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    msg.content
                  )}
                </div>
                {msg.role === "user" && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary">
                    <User className="h-4 w-4 text-primary-foreground" />
                  </div>
                )}
              </div>
            ))}
            {isLoading && messages[messages.length - 1]?.role !== "assistant" && (
              <div className="flex gap-2">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
                  <Bot className="h-4 w-4 text-primary" />
                </div>
                <div className="bg-muted rounded-2xl rounded-bl-md px-3 py-2">
                  <div className="flex gap-1">
                    <span className="h-2 w-2 rounded-full bg-muted-foreground/40 animate-bounce" />
                    <span className="h-2 w-2 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:0.15s]" />
                    <span className="h-2 w-2 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:0.3s]" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <div className="border-t p-3">
            {attachment && (
              <div className="mb-2 flex items-center justify-between rounded-md border bg-muted/40 px-2 py-1.5 text-xs">
                <span className="truncate">Attached: {attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".txt,.md,.csv,.json,.xml,.html,.log,.ts,.tsx,.js,.jsx,.py,.java,.pdf"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleAttachFile(file);
                e.currentTarget.value = "";
              }}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex gap-2"
            >
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-xl"
                onClick={() => fileInputRef.current?.click()}
                title="Upload file"
                disabled={isLoading}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-xl"
                onClick={isSpeaking ? stopSpeaking : toggleMic}
                title={isSpeaking ? "Stop speaking" : "Voice input"}
                disabled={isLoading || !speechSupported}
              >
                {isSpeaking ? (
                  <Square className="h-4 w-4" />
                ) : isListening ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </Button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a clinical question..."
                className="flex-1 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                disabled={isLoading}
              />
              <Button
                type="submit"
                size="icon"
                disabled={!input.trim() || isLoading}
                className="h-9 w-9 rounded-xl"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Tip: Include age, symptoms, vitals, duration, and current medications for better responses.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
