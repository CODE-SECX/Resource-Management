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

/**
 * For the functions that write with the service role, which ignores RLS: the same finance_* limit,
 * and every read and write is pinned to one user's rows.
 */
export function ownedBy(admin: SupabaseClient, userId: string) {
  const table = (name: string) => {
    if (!/^finance_[a-z_]+$/.test(name)) throw new Error(`Finance may not access "${name}"`);
    return admin.from(name);
  };
  const own = (row: Record<string, unknown>) => ({ ...row, user_id: userId });
  return {
    userId,
    from(name: string) {
      table(name); // refuse at once, not only when a query is built
      return {
        select: (columns: string) => {
          if (!/^[a-z_*, ]+$/.test(columns)) throw new Error(`Finance may not select "${columns}"`);
          return table(name).select(columns).eq('user_id', userId);
        },
        insert: (row: Record<string, unknown>) => table(name).insert(own(row)),
        upsert: (rows: Record<string, unknown>[], options: { onConflict: string }) => table(name).upsert(rows.map(own), options),
        update: (values: Record<string, unknown>) => table(name).update(values).eq('user_id', userId),
        delete: () => table(name).delete().eq('user_id', userId),
      };
    },
  };
}

export type OwnerDb = ReturnType<typeof ownedBy>;
