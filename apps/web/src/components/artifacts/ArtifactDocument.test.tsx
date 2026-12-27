import { readFileSync } from 'node:fs'
import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ArtifactDocument } from './ArtifactDocument'

afterEach(cleanup)

it('renders the real mental model table and preserves section confidence', () => {
  const markdown = readFileSync('../../fixtures/tiny/artifacts/MENTAL_MODEL.md', 'utf8')
  const { container } = render(<ArtifactDocument markdown={markdown} />)
  expect(screen.getByRole('columnheader', { name: 'Directory' })).toBeVisible()
  expect(screen.getByRole('cell', { name: '2' })).toBeVisible()
  expect(container.querySelectorAll('[data-confidence="INFERRED"]')).toHaveLength(2)
  expect(container.querySelector('h1')).toBeNull()
})

it('renders only exact inline confidence tags as labeled, patterned badges', () => {
  const { container } = render(<ArtifactDocument markdown={'`[EXTRACTED]` `[INFERRED]` `AMBIGUOUS`\n\nUntagged rule.\n\n`not EXTRACTED`\n\n```\nEXTRACTED\n```'} />)
  expect(container.querySelectorAll('.confidence-badge')).toHaveLength(3)
  expect(container.querySelectorAll('.confidence-badge svg')).toHaveLength(3)
  expect(container.querySelectorAll('.confidence-pattern')).toHaveLength(3)
  expect(container.querySelector('pre code')?.textContent).toBe('EXTRACTED\n')
  expect(screen.getByText('Untagged rule.').querySelector('.confidence-badge')).toBeNull()
})

it('omits raw HTML, remote media and unsafe links, retaining safe link text', () => {
  const { container } = render(<ArtifactDocument markdown={'<script>alert(1)</script>\n\n<iframe src="https://evil.invalid"></iframe>\n\n![tracking](https://evil.invalid/pixel.png)\n\n[bad](javascript:alert%281%29) [relative](../../account) [safe](https://example.org)\n\n`<img onerror="evil()">`'} />)
  expect(container.querySelector('script, iframe, img')).toBeNull()
  expect(screen.queryByRole('link', { name: 'bad' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'relative' })).toBeNull()
  expect(screen.getByRole('link', { name: 'safe' })).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByText('<img onerror="evil()">')).toBeVisible()
})

it('keeps original brief rules and all explicitly supplied tags', () => {
  const markdown = readFileSync('../../fixtures/tiny/artifacts/AGENT_BRIEF.md', 'utf8')
  const { container } = render(<ArtifactDocument markdown={markdown} />)
  expect(container.querySelectorAll('.confidence-badge')).toHaveLength(7)
  expect(screen.getByText(/Never assume/)).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Always' })).toBeVisible()
})
