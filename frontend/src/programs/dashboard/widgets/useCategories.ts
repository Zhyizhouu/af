import { useEffect, useState } from 'react';
import { useSession } from '../../../app/session';
import { listCategories, type EventCategory } from '../../calendar/categories';

export function useCategories(): EventCategory[] {
  const { revision } = useSession();
  const [categories, setCategories] = useState<EventCategory[]>([]);

  useEffect(() => {
    let current = true;
    void listCategories().then((next) => {
      if (current) setCategories(next);
    });
    return () => {
      current = false;
    };
  }, [revision]);

  return categories;
}
