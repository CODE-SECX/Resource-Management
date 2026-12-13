// Changed values for a command, kept only in this browser and only for a short while.
import type { Edits } from './commandParts';

const PREFIX = 'command-draft:';
export const DRAFT_MINUTES = 10;

interface Draft {
  edits: Edits;
  expiresAt: number;
}

function read(key: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    if (draft && draft.expiresAt > Date.now()) return draft;
    localStorage.removeItem(key);
  } catch {
    // Storage blocked or unreadable: behave as if there is no draft.
  }
  return null;
}

export const loadDraft = (commandId: string) => read(PREFIX + commandId);

/** Saving restarts the clock; saving no edits removes the draft. */
export function saveDraft(commandId: string, edits: Edits) {
  try {
    if (Object.keys(edits).length === 0) localStorage.removeItem(PREFIX + commandId);
    else {
      const draft: Draft = { edits, expiresAt: Date.now() + DRAFT_MINUTES * 60_000 };
      localStorage.setItem(PREFIX + commandId, JSON.stringify(draft));
    }
  } catch {
    // Storage full or blocked: the preview still works, it just isn't remembered.
  }
}

function draftKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
  } catch {
    return [];
  }
}

// Drafts can hold passwords, so they are deleted on expiry, not just ignored.
export const purgeExpiredDrafts = () => draftKeys().forEach(read);

export const clearDrafts = () => draftKeys().forEach((key) => localStorage.removeItem(key));
