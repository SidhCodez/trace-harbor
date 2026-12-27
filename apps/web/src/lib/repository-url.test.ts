import { expect, it } from 'vitest'
import { isPublicRepositoryUrl } from '@trace-harbor/contracts'

it.each([
  'http://github.com/a/b', 'https://evil.com/a/b', 'https://github.com@evil.com/a/b',
  'file:///tmp/repo', 'ssh://git@github.com/a/b', 'https://github.com/a/b/tree/main',
  'https://github.com/a/b?x=y', 'https://github.com/a/b#main', 'https://github.com/a/b/',
  'https://github.com/../b', 'https://github.com/a/..', 'https://github.com/./b',
  'https://github.com/a/.', 'https://github.com/a/b\n', 'https://github.com/a/b\r',
  `https://github.com/a/${'b'.repeat(101)}`, `https://github.com/${'a'.repeat(101)}/b`,
])('rejects noncanonical repository input: %s', url => expect(isPublicRepositoryUrl(url)).toBe(false))

it.each(['.github', '_tools', '-example', 'Hello-World', '...','a'.repeat(100)])(
  'preserves the API admission rule for %s', name => expect(isPublicRepositoryUrl(`https://github.com/octocat/${name}`)).toBe(true),
)
