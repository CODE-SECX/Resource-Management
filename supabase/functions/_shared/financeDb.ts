// The only database handle the Finance AI gets. It can reach tables named finance_* and nothing
// else: no other table, no database functions, and no embedded joins that could pull in other tables.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export function financeOnly(db: SupabaseClient) {
  return {
    from(table: string) {
      if (!/^finance_[a-z_]+$/.test(table)) throw new Error(`Finance AI may not access "${table}"`);
      return {
        select(columns: string) {
          if (!/^[a-z_*, ]+$/.test(columns)) throw new Error(`Finance AI may not select "${columns}"`);
          return db.from(table).select(columns);
        },
        insert: (row: Record<string, unknown>) => db.from(table).insert(row),
      };
    },
  };
}

export type FinanceDb = ReturnType<typeof financeOnly>;
