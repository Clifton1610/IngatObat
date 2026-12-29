/** Structured cards rendered under assistant messages in the chat UI. */
import type { SafetyWarning } from "../safety";

export type PendingTool = "create_reminder" | "create_reminders_batch" | "log_dose";

export type PendingStatus = "pending" | "executing" | "executed" | "cancelled" | "failed" | "expired";

export type ChatCard =
  | {
      kind: "confirm";
      pendingActionId: string;
      tool: PendingTool;
      title: string;
      lines: [string, string][];
      warnings: SafetyWarning[];
      /** How the user's own wording was understood (language layer). */
      languageNotes?: string[];
      /** Set when the proposed times disagree with the deterministic parse. */
      languageMismatch?: string | null;
      expiresAt: string;
      /** Filled in when history is loaded; live cards start as "pending". */
      status?: PendingStatus;
      resultMessage?: string | null;
    }
  | { kind: "profile_missing"; fields: string[] }
  | { kind: "clarify"; question: string; options: string[] }
  | { kind: "emergency"; variant: "medical" | "self_harm" }
  | { kind: "result"; ok: boolean; message: string };

/** Events streamed from POST /api/chat as newline-delimited JSON. */
export type ChatStreamEvent =
  | { type: "text"; delta: string }
  | { type: "card"; card: ChatCard }
  | { type: "status"; message: string }
  | { type: "done"; messageId: string; mode: "llm" | "mock" | "rule" }
  | { type: "error"; message: string };
