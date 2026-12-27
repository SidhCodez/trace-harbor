import { useEffect, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowRight, Check, Circle, LoaderCircle, X } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import type { AnalyzeResponse } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { isPermanentJobError, isTerminalJob, useJobStatus } from '@/lib/useJobStatus'
import { ErrorState, Loading, StatusBadge } from '@/components/layout/Shared'
import { useMotion } from '@/components/layout/state'

const configuredLongRunSeconds = Number(import.meta.env.VITE_LONG_RUN_SECONDS)
const longRunSeconds = Number.isFinite(configuredLongRunSeconds) && configuredLongRunSeconds > 0 ? configuredLongRunSeconds : 120

export function JobStatus() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const scope = useRef<HTMLDivElement>(null)
  const { reduced } = useMotion()
  const query = useJobStatus(id)
  const job = query.data
  const retry = useMutation({ mutationFn: () => api<AnalyzeResponse>(`/repo/${encodeURIComponent(job!.repoId)}/reanalyze`, { method: 'POST' }), onSuccess: data => navigate(`/jobs/${data.jobId}`) })
  useGSAP(() => { if (!reduced && job) gsap.from('.pipeline-panel', { y: 12, duration: 0.35, ease: 'power2.out' }) }, { scope, dependencies: [Boolean(job), reduced], revertOnUpdate: true })
  useEffect(() => {
    if (job?.state !== 'completed') return
    void client.invalidateQueries({ queryKey: ['repo', job.repoId] })
    void client.invalidateQueries({ queryKey: ['jobs'] })
    const timer = window.setTimeout(() => navigate(`/repo/${job.repoId}/overview`, { replace: true }), 1800)
    return () => window.clearTimeout(timer)
  }, [job?.state, job?.repoId, client, navigate])
  if (!job && query.fetchStatus === 'paused') return <div className="page"><p role="status" className="notice">You’re offline. We’ll reconnect when your connection returns.</p><Link className="pill-link" to="/">Back to repositories</Link></div>
  if (!job && query.isPending) return <div className="page"><Loading label="Finding your analysis" /></div>
  if (isPermanentJobError(query.error) || !job) return <div className="page">
    <ErrorState error={query.error} retry={() => query.refetch()} />
    {!isPermanentJobError(query.error) && <p role="status">Reconnecting… We’ll keep checking for your analysis.</p>}
    <Link className="pill-link" to="/">Back to repositories</Link>
  </div>
  const completed = job.steps.filter(step => step.state === 'done').length
  const elapsed = Math.floor(job.elapsedSeconds)
  const terminal = isTerminalJob(job.state)
  return <div className="page job-page" ref={scope}><p className="eyebrow">{terminal ? 'ANALYSIS STATUS' : 'ANALYSIS IN PROGRESS'}</p><div className="job-heading"><h1>{job.state === 'completed' ? 'Your bearings, found.' : job.state === 'failed' ? 'Analysis interrupted.' : job.state === 'cancelled' ? 'Analysis cancelled.' : 'Connecting the dots.'}</h1><StatusBadge state={job.state} /></div><p className="lede mono">{job.repoName}</p><section className="pipeline-panel panel"><div className="split"><h2>{job.state === 'queued' ? 'Waiting for a free worker' : job.state === 'completed' ? 'Ready to explore' : 'Repository pipeline'}</h2><span className="elapsed">{Math.floor(elapsed / 60)}m {elapsed % 60}s elapsed</span></div><div className="job-progress" role="status" aria-live="polite"><progress aria-label="Completed analysis stages" value={completed} max={Math.max(1, job.steps.length)} /><span>{completed} of {job.steps.length} stages complete</span></div><ol className="pipeline-steps">{job.steps.map((step, index) => <li key={step.key} className={`step-${step.state}`} aria-current={step.state === 'active' ? 'step' : undefined}><span className="step-icon">{step.state === 'done' ? <Check size={19} aria-label="Completed" /> : step.state === 'active' ? <LoaderCircle size={20} className="loading-icon" aria-label="Running" /> : step.state === 'failed' ? <X size={20} aria-label="Failed" /> : <Circle size={18} aria-label="Pending" />}</span><div><span className="eyebrow">STAGE {String(index + 1).padStart(2, '0')}</span><h3>{step.label}</h3><p>{step.state === 'active' ? 'Working' : step.state === 'done' ? 'Finished' : step.state === 'failed' ? 'Stopped here' : 'Waiting'}</p></div></li>)}</ol><p className="small-copy">The engine parses source code, reads history, builds its graph, and writes reports during extraction. It does not report live progress for those internal steps.</p>{!terminal && job.elapsedSeconds >= longRunSeconds && <p className="notice">Large repositories can take several minutes.</p>}{(query.isError || query.fetchStatus === 'paused') && <p role="status" className="notice">Reconnecting… Your last received progress is shown. We’ll keep checking.</p>}{job.error && <div role="alert" className="error-state"><div><strong>{job.error.message}</strong><p>{job.error.hint}</p></div></div>}{retry.isError && <ErrorState error={retry.error} retry={() => retry.mutate()} />}<div className="button-row">{job.state === 'completed' && <Link className="pill-link primary" to={`/repo/${job.repoId}/overview`}>View results <ArrowRight size={17} aria-hidden="true" /></Link>}{job.state === 'failed' && <button className="pill primary" disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? 'Starting…' : 'Retry analysis'}</button>}<Link className="pill-link" to="/">{terminal ? 'Start another analysis' : 'Back to repositories'}</Link></div></section></div>
}
