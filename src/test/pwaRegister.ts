// Stands in for vite-plugin-pwa's virtual module in tests; set needRefresh to show the notice.
import { useState } from 'react';

export const pwa = { needRefresh: false, updateServiceWorker: async (_reload?: boolean) => {} };

export function useRegisterSW() {
  const needRefresh = useState(pwa.needRefresh);
  return { needRefresh, offlineReady: useState(false), updateServiceWorker: pwa.updateServiceWorker };
}
