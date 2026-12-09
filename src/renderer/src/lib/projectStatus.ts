// Compact per-repository snapshot used by the Projects home page: branch, upstream
// divergence, working-tree counts, last commit and when the repo was last fetched.
import { Repo } from './git'
import { classify, FLOW_DEFAULTS, readFlowConfig } from './gitflow'
import type { FlowType } from './gitflow'

export interface ProjectStatus {
  exists: boolean // false when the folder is gone or is no longer a git repo
  branch: string | null // short branch name, or `detached <shortsha>`, or null for an empty repo with no HEAD name
  detached: boolean
  flowType: FlowType | null
  upstream: string | null // e.g. "origin/develop", null when the branch has no upstream
  ahead: number // commits on HEAD not on upstream (0 when no upstream)
  behind: number // commits on upstream not on HEAD (0 when no upstream)
  staged: number
  modified: number // unstaged changes to tracked files
  untracked: number
  conflicted: number
  lastCommit: { subject: string; time: number } | null // time in ms; null for a repo with no commits
  lastFetched: number | null // ms, mtime of FETCH_HEAD; null if never fetched
}

function emptyStatus(exists: boolean): ProjectStatus {
  return {
    exists,
    branch: null,
    detached: false,
    flowType: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    staged: 0,
    modified: 0,
    untracked: 0,
    conflicted: 0,
    lastCommit: null,
    lastFetched: null
  }
}

export async function loadProjectStatus(path: string): Promise<ProjectStatus> {
  if (!(await window.api.exists('/', path))) return emptyStatus(false)
  if (!(await Repo.isRepo(path))) return emptyStatus(false)

  const repo = new Repo(path)
  const s = emptyStatus(true)

  // Never throw for a repo that exists: a failing git call yields zero counts.
  try {
    const [symbolic, sha, upstreamOut, status, logOut, fetchHeadPath] = await Promise.all([
      repo.tryRun(['symbolic-ref', '--short', '-q', 'HEAD']),
      repo.tryRun(['rev-parse', '--short', 'HEAD']),
      repo.tryRun(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
      repo.status().catch(() => null),
      repo.tryRun(['log', '-1', '--format=%s%x1f%ct']),
      repo.tryRun(['rev-parse', '--git-path', 'FETCH_HEAD'])
    ])

    const branch = symbolic?.trim() || null
    if (branch) {
      s.branch = branch
    } else {
      const short = sha?.trim() || null
      if (short) {
        s.branch = 'detached ' + short
        s.detached = true
      }
    }

    s.upstream = upstreamOut?.trim() || null

    const counts = s.upstream
      ? await repo.tryRun(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])
      : null
    if (counts) {
      const [ahead, behind] = counts.trim().split(/\s+/)
      s.ahead = +ahead || 0
      s.behind = +behind || 0
    }

    if (status) {
      s.staged = status.staged.length
      s.conflicted = status.conflicted.length
      for (const f of status.unstaged) {
        if (f.status === '?') s.untracked++
        else s.modified++
      }
    }

    const logLine = logOut ? logOut.replace(/\n$/, '') : ''
    if (logLine) {
      const [subject, time] = logLine.split('\x1f')
      const secs = +time
      if (subject !== undefined && Number.isFinite(secs)) s.lastCommit = { subject, time: secs * 1000 }
    }

    const fetchHead = fetchHeadPath?.trim()
    if (fetchHead) s.lastFetched = await window.api.mtime(path, fetchHead)

    if (!s.detached) {
      const cfg = await readFlowConfig(repo)
      s.flowType = classify(s.branch, cfg ?? FLOW_DEFAULTS)?.type ?? null
    }
  } catch {
    // ignore: the repository exists but could not be inspected
  }

  return s
}

/** Load statuses for many repositories, at most `concurrency` at a time, reporting each as it lands. */
export async function loadProjectStatuses(
  paths: string[],
  onEach: (path: string, s: ProjectStatus) => void,
  concurrency = 4
): Promise<void> {
  const queue = [...paths]
  const worker = async (): Promise<void> => {
    for (;;) {
      const path = queue.shift()
      if (path === undefined) return
      let status: ProjectStatus
      try {
        status = await loadProjectStatus(path)
      } catch {
        status = emptyStatus(false)
      }
      onEach(path, status)
    }
  }
  const n = Math.max(1, Math.min(concurrency, queue.length))
  await Promise.all(Array.from({ length: n }, () => worker()))
}

/** Fetch every remote of the project (pruning and tags). Throws GitError on failure. */
export async function fetchProject(path: string): Promise<void> {
  await new Repo(path).fetch()
}
