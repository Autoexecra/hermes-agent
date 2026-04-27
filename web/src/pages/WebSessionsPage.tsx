import { useCallback, useEffect, useRef, useState } from "react";
import {
  LoaderCircle,
  MessageSquare,
  Plus,
  SendHorizontal,
} from "lucide-react";
import { H2 } from "@nous-research/ui";
import { api } from "@/lib/api";
import type {
  DashboardChatSessionStatus,
  SessionInfo,
  SessionMessage,
} from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { Markdown } from "@/components/Markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

function ChatMessageBubble({ msg }: { msg: SessionMessage }) {
  const { t } = useI18n();
  const roleMeta: Record<string, { label: string; className: string }> = {
    user: {
      label: t.sessions.roles.user,
      className: "bg-primary/10 border-primary/20 ml-6",
    },
    assistant: {
      label: t.sessions.roles.assistant,
      className: "bg-success/10 border-success/20 mr-6",
    },
    system: {
      label: t.sessions.roles.system,
      className: "bg-muted border-border",
    },
    tool: {
      label: msg.tool_name
        ? `${t.sessions.roles.tool}: ${msg.tool_name}`
        : t.sessions.roles.tool,
      className: "bg-warning/10 border-warning/20",
    },
  };

  const meta = roleMeta[msg.role] ?? roleMeta.system;

  return (
    <div className={`border p-3 ${meta.className}`}>
      <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-muted-foreground">
        <span>{meta.label}</span>
        {msg.timestamp && <span>{timeAgo(msg.timestamp)}</span>}
      </div>

      {msg.content ? (
        msg.role === "assistant" ? (
          <Markdown content={msg.content} />
        ) : (
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {msg.content}
          </div>
        )
      ) : (
        <div className="text-sm text-muted-foreground">(empty)</div>
      )}

      {msg.tool_calls && msg.tool_calls.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {msg.tool_calls.map((toolCall) => (
            <pre
              key={toolCall.id}
              className="overflow-x-auto border border-warning/20 bg-warning/5 p-2 text-xs text-warning"
            >
              {toolCall.function.name}
              {"\n"}
              {toolCall.function.arguments}
            </pre>
          ))}
        </div>
      )}
    </div>
  );
}

export default function WebSessionsPage() {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [status, setStatus] = useState<DashboardChatSessionStatus | null>(null);
  const [draft, setDraft] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const resp = await api.getSessions(50, 0);
      setSessions(resp.sessions);
      setSelectedId((prev) => {
        if (prev && resp.sessions.some((session) => session.id === prev)) {
          return prev;
        }
        return resp.sessions[0]?.id ?? null;
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadSelectedSession = useCallback(async (sessionId: string) => {
    setLoadingMessages(true);
    try {
      const [messageResp, statusResp] = await Promise.all([
        api.getSessionMessages(sessionId),
        api.getDashboardChatStatus(sessionId).catch(() => ({
          session_id: sessionId,
          running: false,
          error: null,
          updated_at: null,
        })),
      ]);
      setMessages(messageResp.messages);
      setStatus(statusResp);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setStatus(null);
      return;
    }
    void loadSelectedSession(selectedId);
  }, [loadSelectedSession, selectedId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadSessions();
      if (selectedId) {
        void loadSelectedSession(selectedId);
      }
    }, status?.running ? 1500 : 4000);
    return () => window.clearInterval(interval);
  }, [loadSelectedSession, loadSessions, selectedId, status?.running]);

  useEffect(() => {
    const node = messagesRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, selectedId]);

  const createSession = useCallback(async () => {
    setCreating(true);
    setError(null);
    try {
      const resp = await api.createDashboardSession();
      setSelectedId(resp.session.id);
      await loadSessions();
      await loadSelectedSession(resp.session.id);
      return resp.session.id;
    } catch (err) {
      setError(String(err));
      return null;
    } finally {
      setCreating(false);
    }
  }, [loadSelectedSession, loadSessions]);

  const sendMessage = useCallback(async () => {
    const message = draft.trim();
    if (!message || sending || status?.running) return;

    setSending(true);
    setError(null);

    try {
      let sessionId = selectedId;
      if (!sessionId) {
        sessionId = await createSession();
      }
      if (!sessionId) return;

      await api.sendDashboardMessage(sessionId, message);
      setDraft("");
      await loadSelectedSession(sessionId);
      await loadSessions();
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  }, [createSession, draft, loadSelectedSession, loadSessions, selectedId, sending, status?.running]);

  const selectedSession = sessions.find((session) => session.id === selectedId) ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <section className="border border-border bg-card/60">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-muted-foreground" />
            <H2 variant="sm">{t.webSessions.recentSessions}</H2>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void createSession();
            }}
            disabled={creating}
          >
            {creating ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {t.webSessions.newSession}
          </Button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-2">
          {loadingSessions ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin" />
            </div>
          ) : sessions.length === 0 ? (
            <div className="p-4 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">{t.webSessions.emptyState}</p>
              <p className="mt-1">{t.webSessions.createFirst}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {sessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => setSelectedId(session.id)}
                  className={`border p-3 text-left transition-colors ${
                    selectedId === session.id
                      ? "border-foreground/35 bg-foreground/5"
                      : "border-border hover:bg-foreground/5"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {session.title || session.preview || t.sessions.untitledSession}
                    </span>
                    {selectedId === session.id && (
                      <Badge variant="outline" className="text-[10px]">
                        {session.source ?? "local"}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {timeAgo(session.last_active)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="border border-border bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div>
            <div className="flex items-center gap-2">
              <H2 variant="sm">{selectedSession?.title || selectedSession?.preview || t.webSessions.title}</H2>
              <Badge variant={status?.running ? "success" : "secondary"} className="text-[10px]">
                {status?.running ? t.webSessions.running : t.webSessions.idle}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {selectedSession?.id ?? t.webSessions.emptyHint}
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void loadSessions();
              if (selectedId) {
                void loadSelectedSession(selectedId);
              }
            }}
          >
            {t.common.refresh}
          </Button>
        </div>

        {error && (
          <div className="border-b border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {status?.error && (
          <div className="border-b border-warning/20 bg-warning/10 px-4 py-3 text-sm text-warning">
            {t.webSessions.failed}: {status.error}
          </div>
        )}

        <div ref={messagesRef} className="flex min-h-[420px] max-h-[68vh] flex-col gap-3 overflow-y-auto p-4">
          {loadingMessages ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <LoaderCircle className="h-5 w-5 animate-spin" />
            </div>
          ) : !selectedId ? (
            <div className="py-12 text-center text-muted-foreground">
              <p className="text-sm font-medium text-foreground">{t.webSessions.emptyState}</p>
              <p className="mt-1 text-xs">{t.webSessions.emptyHint}</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <p className="text-sm font-medium text-foreground">{t.webSessions.noMessages}</p>
            </div>
          ) : (
            messages.map((msg, index) => (
              <ChatMessageBubble key={`${msg.role}-${index}`} msg={msg} />
            ))
          )}
        </div>

        <div className="border-t border-border p-4">
          <div className="flex flex-col gap-3">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={t.webSessions.inputPlaceholder}
              className="min-h-28 w-full resize-y border border-border bg-background/40 px-3 py-2 font-courier text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/30 focus:ring-1 focus:ring-foreground/20"
              disabled={sending || status?.running}
            />

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {status?.running ? t.webSessions.running : t.webSessions.idle}
              </p>
              <Button onClick={() => void sendMessage()} disabled={!draft.trim() || sending || status?.running}>
                {sending || status?.running ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <SendHorizontal className="h-3.5 w-3.5" />
                )}
                {sending || status?.running ? t.webSessions.sending : t.webSessions.send}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}