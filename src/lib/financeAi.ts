import { callAi, type AskTurn } from './ai';

export interface FinanceSource { type: 'note' | 'call' | 'indicator' | 'scorecard' | 'reminder'; id: string; title: string }

export interface FinanceReply {
  status: 'answered' | 'not_in_data' | 'out_of_scope' | 'no_data' | 'unverified';
  answer: string;
  sources: FinanceSource[];
  omittedNotes: number;
}

export const askFinance = (question: string, history: AskTurn[]) =>
  callAi<FinanceReply>({ question, history }, 'finance-ai');

export const sourcePath = ({ type, id }: FinanceSource) =>
  type === 'note' ? `/finance/${id}` : type === 'indicator' ? '/finance?tab=indicators' : type === 'reminder' ? '/finance?tab=later' : '/finance?tab=calls';
