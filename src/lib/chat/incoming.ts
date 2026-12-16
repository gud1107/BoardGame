import { stripControlChars } from "./sanitize";
import type { ChatMessage } from "./types";

/**
 * Checks a chat message another device broadcast. Anyone who knows the room
 * code can send one, so it's rebuilt field by field, and a SYSTEM line is
 * refused — real ones are always made locally, never received.
 */
export function acceptChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (m.type !== "USER" && m.type !== "EMOJI") return null;
  if (typeof m.id !== "string" || typeof m.deviceId !== "string" || typeof m.body !== "string") return null;
  const body = stripControlChars(m.body);
  if (!body) return null;
  const at = typeof m.createdAt === "string" && !Number.isNaN(Date.parse(m.createdAt)) ? m.createdAt : new Date().toISOString();
  return {
    id: m.id.slice(0, 64),
    channel: typeof m.channel === "string" ? m.channel.slice(0, 120) : "",
    deviceId: m.deviceId.slice(0, 64),
    senderName: (typeof m.senderName === "string" ? stripControlChars(m.senderName).slice(0, 24) : "") || "게스트",
    body,
    type: m.type,
    createdAt: at,
  };
}
