import type { FileHistory, Repo } from '@trace-harbor/contracts'

export function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date)
}

export function historyScope(repo: Pick<Repo, 'historyLimitKind' | 'historyLimit' | 'historyTruncated'>) {
  if (repo.historyLimitKind === 'clone_depth') return `Clone depth: ${repo.historyLimit} · ${repo.historyTruncated ? 'Shallow history' : 'Available branch history'}`
  if (repo.historyLimitKind === 'fixture_commits') return `Saved history: ${repo.historyLimit} commits`
  return `Configured history limit: ${repo.historyLimit} · Exact scope unavailable`
}

export function missingHistory(reason: FileHistory['unavailableReason']) {
  return reason === 'no_history_in_window' ? 'No file touches were found in the analyzed history window.' : 'Not analyzed for history.'
}
