import { Button, Description, Dropdown, Label, ListBox, SearchField, Select, Spinner, Tooltip } from '@heroui/react'
import { Check, ChevronDown, Cloud, Copy, GitCommitHorizontal, GitMerge, SlidersHorizontal, Tag } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState, type JSX, type MouseEvent } from 'react'
import type { LogOrder, Repo } from '../lib/git'
import { readFlowConfig, type FlowConfig } from '../lib/gitflow'
import type { Commit, CommitDetail, FileChange } from '../lib/types'
import { assignBranches, layoutGraph, laneX, LANE_W, ROW_H, type BranchInfo, type GraphRow } from '../lib/graph'
import { DiffView, EmptyHint } from './DiffView'
import { Avatar, errorMessage, ErrorState, formatDate, StatusIcon, timeAgo } from './ui'

const PAGE = 400
// Filters, column headers, the minimum list and the splitter.
const DETAILS_RESERVED = 180
const DETAILS_MIN = 120

interface Props {
  repo: Repo
  reloadKey: number
  remotes: string[]
  selectRef: { ref: string; nonce: number } | null
  onCommitMenu: (e: MouseEvent, c: Commit) => void
  onError: (e: unknown) => void
}

export function HistoryView({ repo, reloadKey, remotes, selectRef, onCommitMenu, onError }: Props) {
  const [commits, setCommits] = useState<Commit[]>([])
  const [loaded, setLoaded] = useState(false)
  const [logLoading, setLogLoading] = useState(true)
  const [logError, setLogError] = useState<string | null>(null)
  const [logRetry, setLogRetry] = useState(0)
  const [limit, setLimit] = useState(PAGE)
  const [allBranches, setAllBranches] = useState(true)
  const [order, setOrder] = useState<LogOrder>(() => {
    try {
      return localStorage.getItem('historyOrder') === 'topo' ? 'topo' : 'date'
    } catch {
      return 'date'
    }
  })
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Commit[]>([])
  const [total, setTotal] = useState(0)
  const [resultQuery, setResultQuery] = useState('')
  const [searchLimit, setSearchLimit] = useState(PAGE)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchRetry, setSearchRetry] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<CommitDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const [selFile, setSelFile] = useState<FileChange | null>(null)
  const [diff, setDiff] = useState<string | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [diffRetry, setDiffRetry] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [flow, setFlow] = useState<FlowConfig | null>(null)
  const [viewH, setViewH] = useState(600)
  const [bottomH, setBottomH] = useState(340)
  const [rootH, setRootH] = useState(600)
  const [rootW, setRootW] = useState(900)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef<string | null>(null)
  const lastQuery = useRef('')
  // Latest commits/results, so async failures know whether there is still something on screen.
  const commitsRef = useRef<Commit[]>([])
  const resultsRef = useRef<Commit[]>([])

  const changeOrder = (next: LogOrder) => {
    setOrder(next)
    try {
      localStorage.setItem('historyOrder', next)
    } catch {
      // A blocked storage must not break the view.
    }
  }

  const commitQuery = (q: string) => {
    if (lastQuery.current === q) return
    lastQuery.current = q
    setQuery(q)
    setSearchLimit(PAGE)
    setResults([])
    setTotal(0)
  }

  // Load log.
  useEffect(() => {
    let cancelled = false
    setLogLoading(true)
    repo
      .log(limit, allBranches, remotes, order)
      .then((c) => {
        if (cancelled) return
        setCommits(c)
        setLoaded(true)
        setLogError(null)
        setLogLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        setLogLoading(false)
        // Keep what is already listed; only a log with nothing to show becomes an error panel.
        if (commitsRef.current.length) onError(e)
        else setLogError(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [repo, reloadKey, limit, allBranches, remotes.join(','), order, logRetry])

  // Load the git-flow config once per repo/reload; a missing config just means defaults.
  useEffect(() => {
    let cancelled = false
    setFlow(null)
    readFlowConfig(repo)
      .then((f) => {
        if (!cancelled) setFlow(f)
      })
      .catch(() => {
        if (!cancelled) setFlow(null)
      })
    return () => {
      cancelled = true
    }
  }, [repo, reloadKey])

  // Debounce the search box; clearing it takes effect immediately.
  useEffect(() => {
    const q = search.trim()
    if (!q) {
      commitQuery('')
      return
    }
    const t = setTimeout(() => commitQuery(q), 300)
    return () => clearTimeout(t)
  }, [search])

  // Search the whole history, not just the loaded log.
  useEffect(() => {
    if (!query) return
    let cancelled = false
    setSearchError(null)
    repo
      .searchLog(query, searchLimit, allBranches, remotes, order)
      .then((r) => {
        if (cancelled) return
        setResults(r.commits)
        setTotal(r.total)
        setResultQuery(query)
      })
      .catch((e) => {
        if (cancelled) return
        setResultQuery(query)
        // Keep existing matches visible; only report in place when there is nothing to show.
        if (resultsRef.current.length) onError(e)
        else setSearchError(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [repo, reloadKey, query, searchLimit, allBranches, remotes.join(','), order, searchRetry])

  useEffect(() => {
    commitsRef.current = commits
  }, [commits])

  useEffect(() => {
    resultsRef.current = results
  }, [results])

  const graph = useMemo(() => layoutGraph(commits), [commits])
  const headName = useMemo(() => (commits.find((c) => c.refs.some((r) => r.kind === 'head'))?.refs.find((r) => r.kind === 'local')?.name ?? null), [commits])
  const branches = useMemo(() => assignBranches(commits, flow, headName), [commits, flow, headName])
  const filtered = query ? results : null
  const list = filtered ?? commits
  const graphW = filtered ? 0 : Math.min(graph.maxLanes * LANE_W + 12, 280)

  // Track viewport height for virtualization.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewH(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Track the root size so the details pane never outgrows the space available.
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setRootH(el.clientHeight)
      setRootW(el.clientWidth)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scrollToIndex = (i: number) => {
    const el = listRef.current
    if (!el) return
    const top = i * ROW_H
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW_H * 2) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 3)
    }
  }

  const selectHash = (hash: string) => {
    pendingRef.current = hash
    setSearch('')
    commitQuery('')
    const i = commits.findIndex((c) => c.hash === hash)
    if (i >= 0) {
      setSelected(hash)
      requestAnimationFrame(() => scrollToIndex(i))
      pendingRef.current = null
    } else {
      setSelected(hash)
      if (commits.length >= limit && limit < 20000) setLimit((l) => l + PAGE * 5)
    }
  }

  // Jump to a branch/tag selected in the sidebar.
  useEffect(() => {
    if (!selectRef) return
    setSearch('')
    commitQuery('')
    repo.tryRun(['rev-parse', '--verify', '-q', `${selectRef.ref}^{commit}`]).then((h) => {
      const hash = h?.trim()
      if (hash) selectHash(hash)
    })
  }, [selectRef?.nonce])

  useEffect(() => {
    const h = pendingRef.current
    if (!h) return
    const i = commits.findIndex((c) => c.hash === h)
    if (i >= 0) {
      setSelected(h)
      requestAnimationFrame(() => scrollToIndex(i))
      pendingRef.current = null
    }
  }, [commits])

  // Clearing the search keeps the selected commit and scrolls back to it.
  useEffect(() => {
    if (query || !selected) return
    selectHash(selected)
  }, [query])

  // Load details of the selected commit.
  useEffect(() => {
    setDetail(null)
    setSelFile(null)
    setDiff(null)
    setDetailError(null)
    if (!selected) {
      setDetailLoading(false)
      return
    }
    setDetailLoading(true)
    let cancelled = false
    repo
      .commitDetail(selected)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        setDetailLoading(false)
        if (d.files.length) setSelFile(d.files[0])
      })
      .catch((e) => {
        if (cancelled) return
        setDetailLoading(false)
        setDetailError(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [selected, repo, detailRetry])

  useEffect(() => {
    setDiff(null)
    setDiffError(null)
    if (!selected || !selFile) {
      setDiffLoading(false)
      return
    }
    setDiffLoading(true)
    let cancelled = false
    repo
      .commitDiff(selected, selFile)
      .then((d) => {
        if (cancelled) return
        setDiff(d)
        setDiffLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        setDiffLoading(false)
        setDiffError(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [selFile, selected, repo, diffRetry])

  const onScroll = () => {
    const el = listRef.current!
    setScrollTop(el.scrollTop)
    if (el.scrollTop + el.clientHeight > el.scrollHeight - ROW_H * 40) {
      if (query) {
        if (results.length < total && results.length >= searchLimit) setSearchLimit((n) => n + PAGE)
      } else if (commits.length >= limit) {
        setLimit((l) => l + PAGE)
      }
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = list.findIndex((c) => c.hash === selected)
    const next = Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
    if (list[next]) {
      setSelected(list[next].hash)
      scrollToIndex(next)
    }
  }

  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 10)
  const end = Math.min(list.length, Math.ceil((scrollTop + viewH) / ROW_H) + 10)
  const indexOf = useMemo(() => new Map(commits.map((c, i) => [c.hash, i])), [commits])

  const maxDetailsH = Math.max(DETAILS_MIN, rootH - DETAILS_RESERVED)
  // `bottomH` stays the user's preference; the rendered height is capped to the space available.
  const detailsH = Math.max(DETAILS_MIN, Math.min(bottomH, maxDetailsH))

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault()
    const y0 = e.clientY
    const h0 = detailsH
    const move = (ev: globalThis.MouseEvent) =>
      setBottomH(Math.max(DETAILS_MIN, Math.min(maxDetailsH, h0 - (ev.clientY - y0))))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // The graph may take at most a quarter of the view width.
  const graphCol = Math.max(56, Math.min(graphW, Math.floor(rootW / 4)))

  return (
    <div className="@container flex h-full min-h-0 flex-col" ref={rootRef}>
      {/* Filters */}
      <div className="flex flex-none items-center gap-2 border-b border-separator px-3 py-2">
        <Select
          aria-label="Branches to show"
          variant="secondary"
          className="w-44"
          value={allBranches ? 'all' : 'current'}
          onChange={(k) => setAllBranches(k === 'all')}
        >
          <Select.Trigger className="h-8 min-h-8">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="all" textValue="All branches">
                All branches
                <ListBox.ItemIndicator />
              </ListBox.Item>
              <ListBox.Item id="current" textValue="Current branch">
                Current branch
                <ListBox.ItemIndicator />
              </ListBox.Item>
            </ListBox>
          </Select.Popover>
        </Select>
        <SearchField aria-label="Search commits" variant="secondary" value={search} onChange={setSearch} className="max-w-md flex-1">
          <SearchField.Group className="h-8 min-h-8">
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Search message, author, hash or ref…" spellCheck={false} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <Dropdown>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5">
            <SlidersHorizontal className="size-4" />
            View
            <ChevronDown className="size-3.5 text-muted" />
          </Button>
          <Dropdown.Popover placement="bottom end" className="min-w-60">
            <Dropdown.Menu aria-label="View options" onAction={() => changeOrder(order === 'topo' ? 'date' : 'topo')}>
              <Dropdown.Section>
                <Dropdown.Item id="topo" textValue="Topological order" variant="default">
                  <span className="flex size-4 flex-none items-center justify-center text-muted">
                    {order === 'topo' && <Check className="size-4" />}
                  </span>
                  <Label>Topological order</Label>
                  <Description>Keep each branch’s commits together</Description>
                </Dropdown.Item>
              </Dropdown.Section>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
        <span className="ml-auto text-xs text-muted tabular-nums">
          {query
            ? resultQuery === query
              ? `${results.length.toLocaleString()} of ${total.toLocaleString()} matches`
              : 'Searching…'
            : `${commits.length.toLocaleString()} commits`}
        </span>
      </div>

      {/* Column headers */}
      <div className="flex h-7 flex-none items-center border-b border-separator text-[11px] font-semibold tracking-wide text-muted uppercase">
        <div className="pl-3" style={{ width: graphCol }}>
          Graph
        </div>
        <div className="min-w-40 flex-1 px-2">Description</div>
        <div className="w-28 flex-none px-2">Date</div>
        <div className="w-10 flex-none px-2">Who</div>
        <div className="w-20 flex-none px-2 @max-2xl:hidden">Commit</div>
      </div>

      {/* Commit list */}
      <div className="relative min-h-24 flex-1 overflow-auto outline-none" ref={listRef} onScroll={onScroll} tabIndex={0} onKeyDown={onKeyDown}>
        {logLoading && !list.length ? (
          <div className="flex h-full min-h-32 items-center justify-center p-6 text-sm text-muted">
            <Spinner />
          </div>
        ) : logError && !list.length ? (
          <ErrorState title="Couldn’t load history" message={logError} onRetry={() => setLogRetry((n) => n + 1)} />
        ) : query && searchError && !list.length ? (
          <ErrorState title="Couldn’t search history" message={searchError} onRetry={() => setSearchRetry((n) => n + 1)} />
        ) : (
          <>
            <div style={{ height: list.length * ROW_H, position: 'relative' }}>
              {list.slice(start, end).map((c, k) => {
                const i = start + k
                const gi = indexOf.get(c.hash)!
                const isHead = c.refs.some((r) => r.kind === 'head')
                return (
                  <div
                    key={c.hash}
                    className={`log-row${isHead ? ' head' : ''}${selected === c.hash ? ' selected' : ''}`}
                    style={{ top: i * ROW_H, height: ROW_H }}
                    onMouseDown={() => setSelected(c.hash)}
                    onContextMenu={(e) => {
                      setSelected(c.hash)
                      onCommitMenu(e, c)
                    }}
                  >
                    <div className="flex-none" style={{ width: graphCol }}>
                      {!filtered && (
                        <GraphCell commit={c} row={graph.rows[gi]} width={graphCol} branches={branches} fadeOut={!filtered && commits.length >= limit && i === list.length - 1} />
                      )}
                    </div>
                    <div className="flex min-w-40 flex-1 items-center gap-1.5 px-2">
                      <RefPills commit={c} branches={branches} />
                      {c.parents.length > 1 && <GitMerge className="size-3.5 flex-none text-muted" />}
                      <span className={`truncate ${isHead ? 'font-medium' : ''}`}>{c.subject}</span>
                    </div>
                    <div className="w-28 flex-none px-2 text-xs text-muted tabular-nums" title={formatDate(c.date)}>
                      {Date.now() / 1000 - c.date < 30 * 86400 ? timeAgo(c.date * 1000) : formatDate(c.date).slice(0, 10)}
                    </div>
                    <div className="w-10 flex-none px-2" title={`${c.author} <${c.email}>`}>
                      <Avatar name={c.author} email={c.email} size={20} />
                    </div>
                    <div className="w-20 flex-none px-2 font-mono text-xs text-muted @max-2xl:hidden">{c.hash.slice(0, 7)}</div>
                  </div>
                )
              })}
            </div>
            {loaded && list.length === 0 && (!query || resultQuery === query) && (
              <EmptyHint icon={<GitCommitHorizontal className="size-8 opacity-40" />}>{query ? 'No matching commits' : 'No commits yet'}</EmptyHint>
            )}
          </>
        )}
      </div>

      <div className="splitter-h" onMouseDown={startDrag} />

      {/* Commit details */}
      <div className="flex min-h-0 flex-none flex-col" style={{ height: detailsH }}>
        {detail ? (
          <>
            <CommitHeader detail={detail} onSelect={selectHash} />
            <div className="flex min-h-0 flex-1">
              <div className="flex w-[34%] min-w-64 max-w-[420px] flex-col overflow-y-auto border-r border-separator px-1.5 py-2">
                <div className="flex items-center gap-2 px-1.5 pb-1.5">
                  <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">
                    {detail.files.length} file{detail.files.length === 1 ? '' : 's'} changed
                  </span>
                  <span className="ml-auto flex flex-none items-center gap-2">
                    <span className="font-mono text-[11px] text-success">+{totalAdditions(detail.files)}</span>
                    <span className="font-mono text-[11px] text-danger">−{totalDeletions(detail.files)}</span>
                  </span>
                </div>
                {detail.files.map((f) => (
                  <div
                    key={f.path}
                    className={`list-row h-7 px-2 ${selFile?.path === f.path ? 'selected' : ''}`}
                    onClick={() => setSelFile(f)}
                    title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                  >
                    <StatusIcon status={f.status} />
                    <div className="min-w-0 flex-1">
                      <FileName path={f.path} />
                    </div>
                    <FileCounts file={f} />
                  </div>
                ))}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-9 flex-none items-center gap-2 border-b border-separator px-3 text-[12.5px]">
                  <span className="truncate font-mono">{selFile ? selFile.path : 'No file selected'}</span>
                  {selFile && <FileCounts file={selFile} />}
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  {selFile && diffLoading ? (
                    <div className="flex h-full min-h-32 items-center justify-center gap-3 p-6 text-sm text-muted">
                      <Spinner />
                      Loading diff…
                    </div>
                  ) : selFile && diffError ? (
                    <ErrorState title="Couldn’t load this diff" message={diffError} onRetry={() => setDiffRetry((n) => n + 1)} />
                  ) : (
                    <DiffView diff={selFile ? diff : null} placeholder={detail ? 'Select a file' : ' '} />
                  )}
                </div>
              </div>
            </div>
          </>
        ) : selected && detailLoading ? (
          <div className="flex h-full min-h-32 items-center justify-center p-6 text-sm text-muted">
            <Spinner />
          </div>
        ) : selected && detailError ? (
          <ErrorState title="Couldn’t load this commit" message={detailError} onRetry={() => setDetailRetry((n) => n + 1)} />
        ) : (
          <EmptyHint icon={<GitCommitHorizontal className="size-8 opacity-40" />}>Select a commit to see its details</EmptyHint>
        )}
      </div>
    </div>
  )
}

// Branch name -> BranchInfo, memoised per branches map so a row does not scan it.
const nameIndexCache = new WeakMap<Map<string, BranchInfo>, Map<string, BranchInfo>>()

function branchByName(branches: Map<string, BranchInfo>): Map<string, BranchInfo> {
  let idx = nameIndexCache.get(branches)
  if (idx) return idx
  idx = new Map()
  for (const b of branches.values()) {
    const seen = idx.get(b.name)
    // A local branch is keyed by its own name, so it wins over a remote of the same name.
    if (!seen || (seen.key !== seen.name && b.key === b.name)) idx.set(b.name, b)
  }
  nameIndexCache.set(branches, idx)
  return idx
}

interface Pill {
  name: string
  head: boolean
  merged: string[] // remote refs also pointing at this branch
}

/** Ref labels of one commit: local branches coloured like their graph lane, remotes and tags neutral. */
function RefPills({ commit, branches }: { commit: Commit; branches: Map<string, BranchInfo> }) {
  const byName = branchByName(branches)
  const own = branches.get(commit.hash)?.color ?? 'var(--muted)'
  const localRefs = commit.refs.filter((r) => r.kind === 'local')
  const headRef = commit.refs.find((r) => r.kind === 'head')
  // The log labels the checked-out commit as "HEAD"; its branch is the local ref next to it.
  const headName = headRef ? (localRefs[0]?.name ?? 'HEAD') : null

  const pills: Pill[] = []
  if (headName) pills.push({ name: headName, head: true, merged: [] })
  for (const r of localRefs) {
    if (r.name === headName) continue // already shown as the HEAD pill
    pills.push({ name: r.name, head: false, merged: [] })
  }

  const extraRemotes: string[] = []
  for (const r of commit.refs) {
    if (r.kind !== 'remote') continue
    const i = r.name.indexOf('/')
    const local = i >= 0 ? r.name.slice(i + 1) : r.name
    const pill = pills.find((p) => p.name === local)
    if (pill) pill.merged.push(r.name)
    else extraRemotes.push(r.name)
  }

  return (
    <>
      {pills.map((p) => {
        const color = byName.get(p.name)?.color ?? own
        return p.head ? (
          <span
            key={`head:${p.name}`}
            className="ref-pill font-semibold"
            title="HEAD"
            style={{ background: color, color: 'var(--background)' }}
          >
            <span className="size-1.5 flex-none rounded-full border-[1.5px] border-current" />
            {p.name}
            {p.merged.map((r) => (
              <span key={r} className="inline-flex" title={`Also on ${r}`}>
                <Cloud className="size-3" />
              </span>
            ))}
          </span>
        ) : (
          <span
            key={`local:${p.name}`}
            className="ref-pill"
            style={{ background: `color-mix(in oklab, ${color} 16%, transparent)`, color }}
          >
            {p.name}
            {p.merged.map((r) => (
              <span key={r} className="inline-flex" title={`Also on ${r}`}>
                <Cloud className="size-3" />
              </span>
            ))}
          </span>
        )
      })}
      {extraRemotes.map((r) => (
        <span key={`remote:${r}`} className="ref-pill bg-default text-muted">
          <Cloud className="size-3" />
          {r}
        </span>
      ))}
      {commit.refs
        .filter((r) => r.kind === 'tag')
        .map((r) => (
          <span key={`tag:${r.name}`} className="ref-pill border border-separator bg-transparent text-foreground/80">
            <Tag className="size-3" />
            {r.name}
          </span>
        ))}
    </>
  )
}

export function FileName({ path }: { path: string }) {
  const i = path.lastIndexOf('/')
  return (
    <span className="truncate">
      {i >= 0 && <span className="text-muted">{path.slice(0, i + 1)}</span>}
      {path.slice(i + 1)}
    </span>
  )
}

// ---------- commit details ----------

function totalAdditions(files: FileChange[]): number {
  return files.reduce((n, f) => n + (f.additions ?? 0), 0)
}

function totalDeletions(files: FileChange[]): number {
  return files.reduce((n, f) => n + (f.deletions ?? 0), 0)
}

/** +a / −d of one file; nothing at all for binary files. */
function FileCounts({ file }: { file: FileChange }) {
  if (file.additions === undefined || file.deletions === undefined) return null
  return (
    <span className="flex flex-none items-center gap-2">
      <span className="font-mono text-[11px] text-success">+{file.additions}</span>
      <span className={`font-mono text-[11px] ${file.deletions ? 'text-danger' : 'text-muted'}`}>−{file.deletions}</span>
    </span>
  )
}

/** Header strip of the details pane: message and body on the left, author and parents on the right. */
function CommitHeader({ detail, onSelect }: { detail: CommitDetail; onSelect: (hash: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const [subject, ...rest] = detail.body.split('\n')
  const body = rest.join('\n').trim()
  const long = body.split('\n').length > 3
  return (
    <div className="selectable-text flex flex-wrap gap-x-6 gap-y-3 border-b border-separator px-4 pt-2.5 pb-3.5">
      <div className="min-w-0 flex-[1_1_360px]">
        <div className="text-[15px] leading-snug font-semibold">{subject}</div>
        {body && (
          <>
            <div className={`mt-1.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-muted ${long && !expanded ? 'line-clamp-3' : ''}`}>
              {body}
            </div>
            {long && (
              <button type="button" className="mt-1 text-xs text-accent" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </>
        )}
      </div>
      <div className="flex flex-none flex-col items-start gap-2 text-[12.5px]">
        <div className="flex items-center gap-2">
          <Avatar name={detail.author} email={detail.email} size={24} />
          <span className="font-semibold">{detail.author}</span>
          <span className="text-muted" title={formatDate(detail.date)}>
            {timeAgo(detail.date * 1000)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Tooltip delay={400}>
            <Button size="sm" variant="secondary" className="h-6 gap-1.5 px-2 font-mono text-xs" onPress={() => window.api.copy(detail.hash)}>
              {detail.hash.slice(0, 7)}
              <Copy className="size-3" />
            </Button>
            <Tooltip.Content>Copy full SHA</Tooltip.Content>
          </Tooltip>
          {detail.parents.length > 0 && (
            <>
              <span className="ml-1 flex items-center gap-1 text-muted">
                <GitMerge className="size-3.5" />
                {detail.parents.length > 1 ? 'Parents' : 'Parent'}
              </span>
              {detail.parents.map((p) => (
                <Button key={p} size="sm" variant="ghost" className="h-6 px-1.5 font-mono text-xs text-accent" onPress={() => onSelect(p)}>
                  {p.slice(0, 7)}
                </Button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

const GraphCell = memo(function GraphCell({
  commit: c,
  row,
  width,
  branches,
  fadeOut
}: {
  commit: Commit
  row: GraphRow
  width: number
  branches: Map<string, BranchInfo>
  fadeOut?: boolean
}) {
  const mid = ROW_H / 2
  const els: JSX.Element[] = []
  // Colour follows the branch: a first-parent edge belongs to the child's
  // branch, any other edge to the branch being merged in (the target).
  const edgeColor = (edge: { child: string; k: number; target: string }): string => {
    const child = branches.get(edge.child)?.color
    const target = branches.get(edge.target)?.color
    return (edge.k === 0 ? child : target) ?? child ?? 'var(--muted)'
  }
  const seg = (key: string, x1: number, y1: number, x2: number, y2: number, color: string) => {
    if (x1 === x2) {
      els.push(<line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={2} />)
    } else {
      const my = (y1 + y2) / 2
      els.push(<path key={key} d={`M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}`} stroke={color} strokeWidth={2} fill="none" />)
    }
  }
  // Lanes entering from above: the ones heading for this commit end at its
  // node, every other edge carries straight on down its own column.
  row.before.forEach((lane, i) => {
    if (!lane) return
    if (lane.target === c.hash) seg(`in${i}`, laneX(i), 0, laneX(row.col), mid, edgeColor(lane))
    else seg(`pass${i}`, laneX(i), 0, laneX(i), ROW_H, edgeColor(lane))
  })
  // Edges that start at this node, each still in its own column all the way down.
  for (const out of row.outs) {
    seg(`out${out.k}`, laneX(row.col), mid, laneX(out.slot), ROW_H, edgeColor({ child: c.hash, k: out.k, target: c.parents[out.k] }))
  }
  const color = branches.get(c.hash)?.color ?? 'var(--muted)'
  const x = laneX(row.col)
  const isHead = c.refs.some((r) => r.kind === 'head')
  return (
    <svg width={width} height={ROW_H} className="block">
      {fadeOut && (
        <defs>
          <linearGradient id="lt-graph-fade-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="lt-graph-fade" maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={ROW_H}>
            <rect x="0" y="0" width={width} height={ROW_H} fill="url(#lt-graph-fade-grad)" />
          </mask>
        </defs>
      )}
      {fadeOut ? <g mask="url(#lt-graph-fade)">{els}</g> : els}
      {isHead && <circle cx={x} cy={mid} r={8} fill="none" stroke="var(--accent)" strokeWidth={2} />}
      {c.parents.length > 1 ? (
        <circle cx={x} cy={mid} r={4.5} fill="var(--graph-bg)" stroke={color} strokeWidth={2.5} />
      ) : (
        <circle cx={x} cy={mid} r={5} fill={color} stroke="var(--graph-bg)" strokeWidth={1.5} />
      )}
    </svg>
  )
})
