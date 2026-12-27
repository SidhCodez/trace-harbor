import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Tabs, TabsList, TabsTrigger, TabsContent } from './tabs'
afterEach(cleanup)
it('preserves vertical Radix semantics and arrow-key selection', async () => {
  render(<Tabs defaultValue="first" orientation="vertical">
    <TabsList aria-label="Fixture panels"><TabsTrigger value="first">First</TabsTrigger><TabsTrigger value="second">Second</TabsTrigger></TabsList>
    <TabsContent value="first">First panel</TabsContent><TabsContent value="second">Second panel</TabsContent>
  </Tabs>)
  expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical')
  const first = screen.getByRole('tab', { name: 'First' })
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown' })
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Second' })).toHaveAttribute('aria-selected', 'true'))
  expect(screen.getByRole('tabpanel')).toHaveTextContent('Second panel')
})
