import { AuthProvider } from './lib/auth';
import { router } from './routes';
import { RouterProvider } from 'react-router';
import { Suspense } from 'react';
import { Spinner } from './components';

export default function App() {
  return (
    <AuthProvider>
      <Suspense fallback={<Spinner />}>
        <RouterProvider router={router} />
      </Suspense>
    </AuthProvider>
  );
}
