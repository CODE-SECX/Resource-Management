import { useCallback, useEffect, useState } from 'react';
import { getTaxonomy, type Taxonomy } from '../lib/english';

const EMPTY: Taxonomy = { categories: [], subcategories: [], references: [] };

export function useEnglishTaxonomy() {
  const [taxonomy, setTaxonomy] = useState<Taxonomy>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setTaxonomy(await getTaxonomy());
      setFailed(false);
      setLoaded(true);
    } catch (error) {
      console.error('Error loading My English categories:', error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { taxonomy, loaded, failed, reload };
}
