import { render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, Navigate } from 'react-router'

test('redirect in a memory router', async () => {
  const router = createMemoryRouter([
    { path: '/songs', element: <Navigate to="/login" replace /> },
    { path: '/login', element: <p>login</p> },
  ], { initialEntries: ['/songs'] })
  render(<RouterProvider router={router} />)
  await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  expect(screen.getByText('login')).toBeInTheDocument()
})
