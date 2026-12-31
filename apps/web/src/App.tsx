import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { AppShell, AppState, RequireSession } from './components/layout/Shell'
import { RepoLayout } from './components/layout/RepoLayout'
import { Loading, EmptyState } from './components/layout/Shared'
import { Landing } from './routes/Landing'
import { SignIn, About, Account } from './routes/General'
import { JobStatus } from './routes/JobStatus'
import { Overview } from './routes/Overview'
import './app.css'

const ArchitectureMap = lazy(() => import('./routes/ArchitectureMap'))
const Hotpaths = lazy(() => import('./routes/Hotpaths'))
const Archaeology = lazy(() => import('./routes/Archaeology'))
const Explorer = lazy(() => import('./routes/Explorer'))
const Brief = lazy(() => import('./routes/Brief'))

export default function App() {
  return <AppState><Suspense fallback={<Loading label="Opening Trace Harbor" />}><Routes>
    <Route element={<AppShell />}>
      <Route index element={<Landing />} />
      <Route path="signin" element={<SignIn />} />
      <Route path="login" element={<SignIn />} />
      <Route path="about" element={<About />} />
      <Route element={<RequireSession />}>
        <Route path="account" element={<Account />} />
        <Route path="jobs/:id" element={<JobStatus />} />
        <Route path="repo/:id" element={<RepoLayout />}>
          <Route index element={<Overview />} />
          <Route path="overview" element={<Overview />} />
          <Route path="map" element={<ArchitectureMap />} />
          <Route path="hotpaths" element={<Hotpaths />} />
          <Route path="archaeology" element={<Archaeology />} />
          <Route path="explorer" element={<Explorer />} />
          <Route path="brief" element={<Brief />} />
        </Route>
      </Route>
      <Route path="*" element={<div className="page"><EmptyState title="This page has drifted away." description="Choose Analyze above to open a repository." /></div>} />
    </Route>
  </Routes></Suspense></AppState>
}
