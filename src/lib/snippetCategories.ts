import { supabase } from './supabase';

// The Code page's own categories. Nothing here touches the main taxonomy.
export interface SnippetCategory {
  id: string;
  name: string;
  color: string;
}

export interface SnippetSubcategory {
  id: string;
  category_id: string;
  name: string;
}

export type CategoryTable = 'snippet_categories' | 'snippet_subcategories';

export async function getSnippetCategories() {
  const [categories, subcategories] = await Promise.all([
    supabase.from('snippet_categories').select('id, name, color').order('name'),
    supabase.from('snippet_subcategories').select('id, category_id, name').order('name'),
  ]);
  if (categories.error) throw categories.error;
  if (subcategories.error) throw subcategories.error;
  return {
    categories: (categories.data || []) as SnippetCategory[],
    subcategories: (subcategories.data || []) as SnippetSubcategory[],
  };
}

export async function addCategory(table: CategoryTable, values: { name: string; color?: string; category_id?: string }) {
  const { error } = await supabase.from(table).insert(values);
  if (error) throw error;
}

export async function updateCategory(table: CategoryTable, id: string, values: { name?: string; color?: string }) {
  const { error } = await supabase.from(table).update(values).eq('id', id);
  if (error) throw error;
}

export async function deleteCategory(table: CategoryTable, id: string) {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw error;
}
