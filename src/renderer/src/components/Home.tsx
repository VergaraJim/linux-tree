import { Button, Kbd, SearchField } from '@heroui/react'
import { FolderOpen, FolderPlus, FolderSearch, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchProject, loadProjectStatus, loadProjectStatuses, type ProjectStatus } from '../lib/projectStatus'
import { ProjectTile } from './ProjectTile'
import { notifyError, notifySuccess } from './ui'

export interface RecentRepo {
  path: string
  lastOpened: number
}

interface Props {
  recent: RecentRepo[]
  openTabs: string[]
  onOpen: (path: string) => void
  onPick: () => void
  onNew: () => void
  onRemove: (path: string) => void
}

export function AppLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden>
      <rect x="16" y="16" width="480" height="480" rx="110" fill="#13261b" />
      <path d="M176 128 V384" stroke="#3ecf7f" strokeWidth="38" strokeLinecap="round" fill="none" />
      <path d="M176 330 C176 250 336 270 336 190" stroke="#ff9f1c" strokeWidth="38" strokeLinecap="round" fill="none" />
      <circle cx="176" cy="128" r="44" fill="#3ecf7f" />
      <circle cx="176" cy="384" r="44" fill="#3ecf7f" />
      <circle cx="336" cy="170" r="44" fill="#ff9f1c" />
    </svg>
  )
}

type Filter = 'all' | 'open' | 'push' | 'pull' | 'dirty'
type Sort = 'recent' | 'name' | 'needs'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open in tabs' },
  { id: 'push', label: 'To push' },
  { id: 'pull', label: 'To pull' },
  { id: 'dirty', label: 'Uncommitted' }
]

const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'name', label: 'Name' },
  { id: 'needs', label: 'Needs attention' }
]

/** A missing folder never matches a status filter; a not-yet-loaded project does. */
function uncommitted(s: ProjectStatus | undefined): number {
  if (!s) return 0
  return s.staged + s.modified + s.untracked + s.conflicted
}

function attention(s: ProjectStatus | undefined): number {
  if (!s) return 0
  if (!s.exists) return -1
  return (s.behind > 0 ? 4 : 0) + (s.ahead > 0 ? 2 : 0) + (uncommitted(s) > 0 ? 1 : 0)
}

function folderName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

export function Home({ recent, openTabs, onOpen, onPick, onNew, onRemove }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [statuses, setStatuses] = useState<Record<string, ProjectStatus>>({})
  const [fetching, setFetching] = useState<Record<string, boolean>>({})
  const [fetchingAll, setFetchingAll] = useState(false)
  const [home, setHome] = useState('')

  useEffect(() => {
    window.api.home().then(setHome)
  }, [])

  const key = useMemo(() => recent.map((r) => r.path).join('\n'), [recent])

  const applyStatus = useCallback((path: string, s: ProjectStatus) => {
    setStatuses((prev) => ({ ...prev, [path]: s }))
  }, [])

  // Load every project's status, updating each tile as its result arrives.
  const keyRef = useRef(key)
  keyRef.current = key
  useEffect(() => {
    let cancelled = false
    loadProjectStatuses(key ? key.split('\n') : [], (path, s) => {
      if (!cancelled) applyStatus(path, s)
    })
    return () => {
      cancelled = true
    }
  }, [key, applyStatus])

  // Reload on window focus, at most once every 5 seconds.
  useEffect(() => {
    let last = 0
    return window.api.onFocus(() => {
      const now = Date.now()
      if (now - last < 5000) return
      last = now
      const current = keyRef.current ? keyRef.current.split('\n') : []
      loadProjectStatuses(current, (path, s) => applyStatus(path, s))
    })
  }, [applyStatus])

  const fetchOne = useCallback(
    async (path: string) => {
      setFetching((prev) => ({ ...prev, [path]: true }))
      try {
        await fetchProject(path)
        applyStatus(path, await loadProjectStatus(path))
      } catch (err) {
        notifyError('Couldn’t fetch ' + folderName(path), err)
      } finally {
        setFetching((prev) => ({ ...prev, [path]: false }))
      }
    },
    [applyStatus]
  )

  const fetchAll = useCallback(async () => {
    setFetchingAll(true)
    const failures: string[] = []
    try {
      for (const path of key ? key.split('\n') : []) {
        const s = statuses[path]
        if (s && !s.exists) continue
        setFetching((prev) => ({ ...prev, [path]: true }))
        try {
          await fetchProject(path)
          applyStatus(path, await loadProjectStatus(path))
        } catch (err) {
          failures.push(`${folderName(path)}: ${err instanceof Error ? err.message : String(err)}`)
        } finally {
          setFetching((prev) => ({ ...prev, [path]: false }))
        }
      }
    } finally {
      setFetchingAll(false)
    }
    if (failures.length) notifyError(`Couldn’t fetch ${failures.length} project${failures.length > 1 ? 's' : ''}`, failures.join('\n'))
    else notifySuccess('Fetched all projects')
  }, [key, statuses, applyStatus])

  const matchesFilter = useCallback(
    (path: string, id: Filter): boolean => {
      if (id === 'all') return true
      const s = statuses[path]
      if (s && !s.exists) return false
      if (id === 'open') return openTabs.includes(path)
      if (id === 'push') return (s?.ahead ?? 0) > 0
      if (id === 'pull') return (s?.behind ?? 0) > 0
      return uncommitted(s) > 0
    },
    [statuses, openTabs]
  )

  const counts = useMemo(() => {
    const out = {} as Record<Filter, number>
    for (const f of FILTERS) out[f.id] = recent.filter((r) => matchesFilter(r.path, f.id)).length
    return out
  }, [recent, matchesFilter])

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = recent.filter((r) => matchesFilter(r.path, filter) && (!q || r.path.toLowerCase().includes(q)))
    const byRecent = (a: RecentRepo, b: RecentRepo): number => b.lastOpened - a.lastOpened
    if (sort === 'name') {
      return list.sort((a, b) => folderName(a.path).localeCompare(folderName(b.path)) || byRecent(a, b))
    }
    if (sort === 'needs') {
      return list.sort((a, b) => attention(statuses[b.path]) - attention(statuses[a.path]) || byRecent(a, b))
    }
    return list.sort(byRecent)
  }, [recent, query, filter, sort, statuses, matchesFilter])

  const openCount = useMemo(() => recent.filter((r) => openTabs.includes(r.path)).length, [recent, openTabs])
  const n = recent.length

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-[18px] px-[clamp(16px,4vw,32px)] pt-7 pb-10">
        {/* Header */}
        <div className="animate-fade-in flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_240px]">
            <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
            <p className="mt-1 text-sm text-muted">
              {n} {n === 1 ? 'repository' : 'repositories'} · {openCount} open in tabs
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="gap-2" isDisabled={fetchingAll} onPress={fetchAll}>
              <RefreshCw className={`size-4 ${fetchingAll ? 'animate-spin' : ''}`} />
              Fetch all
            </Button>
            <Button variant="secondary" className="gap-2" onPress={onNew}>
              <FolderPlus className="size-4" />
              New repository
            </Button>
            <Button variant="primary" className="gap-2" onPress={onPick}>
              <FolderOpen className="size-4" />
              Open repository
            </Button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="animate-fade-in flex flex-wrap items-center gap-2" style={{ animationDelay: '60ms' }}>
          {FILTERS.map((f) => {
            const active = filter === f.id
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.id)}
                className={`flex h-[30px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium ${
                  active
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-separator bg-surface text-foreground hover:bg-surface-hover'
                }`}
              >
                {f.label}
                <span className="opacity-70">{counts[f.id]}</span>
              </button>
            )
          })}
          <div className="flex-1" />
          <SearchField aria-label="Filter projects" value={query} onChange={setQuery} className="flex-[1_1_200px] max-w-[300px]">
            <SearchField.Group className="h-8 min-h-8">
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="Filter by name or path…" spellCheck={false} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <div role="group" aria-label="Sort" className="flex rounded-lg border border-separator bg-surface p-0.5">
            {SORTS.map((o) => {
              const active = sort === o.id
              return (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSort(o.id)}
                  className={`h-[26px] rounded-md px-2.5 text-xs font-medium ${active ? 'bg-default text-foreground' : 'text-muted'}`}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Tiles */}
        {n === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-secondary px-6 py-14 text-center">
            <FolderSearch className="size-10 text-muted opacity-60" strokeWidth={1.5} />
            <div>
              <div className="font-medium">No repositories yet</div>
              <div className="mt-1 text-sm text-muted">Open a folder that contains a Git repository, or create a new one.</div>
            </div>
            <div className="mt-1 flex gap-2">
              <Button variant="secondary" size="sm" onPress={onPick} className="gap-2">
                <FolderOpen className="size-4" /> Open repository
              </Button>
              <Button variant="secondary" size="sm" onPress={onNew} className="gap-2">
                <FolderPlus className="size-4" /> New repository
              </Button>
            </div>
          </div>
        ) : sorted.length === 0 ? (
          <div className="px-1 py-7 text-sm text-muted">No projects match this filter.</div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-3">
            {sorted.map((r) => (
              <ProjectTile
                key={r.path}
                path={r.path}
                name={folderName(r.path)}
                home={home}
                isOpen={openTabs.includes(r.path)}
                status={statuses[r.path]}
                fetching={!!fetching[r.path]}
                onOpen={() => onOpen(r.path)}
                onFetch={() => fetchOne(r.path)}
                onRemove={() => onRemove(r.path)}
              />
            ))}
          </div>
        )}

        {/* Shortcuts */}
        <section
          className="animate-fade-in flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted"
          style={{ animationDelay: '120ms' }}
        >
          {[
            [['ctrl', 'O'], 'Open repository'],
            [['ctrl', 'N'], 'New repository'],
            [['ctrl', 'T'], 'Projects'],
            [['ctrl', 'W'], 'Close tab'],
            [['ctrl', 'Tab'], 'Next tab'],
            [['ctrl', '1–9'], 'Jump to tab'],
            [['F5'], 'Refresh']
          ].map(([keys, label]) => (
            <span key={label as string} className="flex items-center gap-2">
              <Kbd className="text-[11px]">
                {(keys as string[]).map((k) =>
                  k === 'ctrl' ? <Kbd.Abbr key={k} keyValue="ctrl" /> : <Kbd.Content key={k}>{k}</Kbd.Content>
                )}
              </Kbd>
              {label as string}
            </span>
          ))}
        </section>
      </div>
    </div>
  )
}
