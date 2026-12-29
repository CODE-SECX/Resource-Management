// Drafts from "Add with AI", and the checks on them, shared with the server.
import { callAi } from './ai';
import type { Draft } from '../../supabase/functions/_shared/financeDraft';

export * from '../../supabase/functions/_shared/financeDraft';
export const draftEntries = (text: string) => callAi<Draft>({ action: 'draft', text }, 'finance-ai');
