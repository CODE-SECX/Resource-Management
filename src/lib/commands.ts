import { supabase } from './supabase';

export interface Command {
  id: string;
  command: string;
  description: string;
  created_at: string;
}

export type CommandInput = Pick<Command, 'command' | 'description'>;

const COLUMNS = 'id, command, description, created_at';

export async function getCommands(): Promise<Command[]> {
  const { data, error } = await supabase.from('commands').select(COLUMNS).order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// `user_id` defaults to auth.uid() in the database, and RLS limits every query to the owner.
export async function createCommand(input: CommandInput): Promise<Command> {
  const { data, error } = await supabase.from('commands').insert(input).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function updateCommand(id: string, input: CommandInput): Promise<Command> {
  const { data, error } = await supabase.from('commands').update(input).eq('id', id).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteCommand(id: string): Promise<void> {
  const { error } = await supabase.from('commands').delete().eq('id', id);
  if (error) throw error;
}
