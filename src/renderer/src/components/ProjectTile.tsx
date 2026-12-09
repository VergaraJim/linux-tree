import { Button, Tooltip } from '@heroui/react'
import { AlertCircle, ArrowDown, ArrowUp, FileDiff, FolderOpen, GitBranch, RefreshCw, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ProjectStatus } from '../lib/projectStatus'
import { timeAgo } from './ui'

/** Number of uncommitted changes (staged, modified, untracked and conflicted). */
export function uncommitted(s: ProjectStatus | undefined): number {
  if (!s) return 0
  return s.staged + s.modified + s.untracked + s.conflicted
}

export interface ProjectTileProps {
  path: string
  name: string
  home: string
  isOpen: boolean
  status: ProjectStatus | undefined
  fetching: boolean
  onOpen: () => void
  onFetch: () => void
  onRemove: () => void
}

function RepoTile({ name }: { name: string }) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  const hue = Math.abs(h) % 360
  return (
    <span
      className="flex size-10 flex-none items-center justify-center rounded-[11px] text-base font-bold"
      style={{ background: `oklch(0.62 0.12 ${hue} / 0.18)`, color: `oklch(0.7 0.14 ${hue})` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

const ORANGE = 'text-[var(--brand-secondary)]'
const ORANGE_SOFT = 'bg-[color-mix(in_oklab,var(--brand-secondary)_14%,transparent)]'

function branchClass(s: ProjectStatus): string {
  if (s.detached) return 'bg-warning-soft text-warning-soft-foreground'
  switch (s.flowType) {
    case 'feature':
      return 'bg-accent-soft text-accent-soft-foreground'
    case 'release':
      return `${ORANGE_SOFT} ${ORANGE}`
    case 'hotfix':
      return 'bg-danger-soft text-danger-soft-foreground'
    default:
      return 'bg-default text-foreground'
  }
}

function syncLabel(s: ProjectStatus): { text: string; cls: string } {
  if (!s.lastCommit) return { text: 'No commits yet', cls: 'text-muted' }
  if (!s.upstream) return { text: 'No upstream', cls: 'text-muted' }
  if (s.ahead > 0 && s.behind > 0) return { text: 'Diverged', cls: ORANGE }
  if (s.ahead > 0) return { text: 'Ready to push', cls: 'text-accent' }
  if (s.behind > 0) return { text: 'Pull available', cls: ORANGE }
  return { text: 'Up to date', cls: 'text-muted' }
}

function StatCell({ title, icon, value, label, cls }: { title: string; icon: ReactNode; value: string; label: string; cls: string }) {
  return (
    <div className="rounded-[9px] bg-background px-2.5 py-2" title={title}>
      <div className={`flex items-center gap-1 text-lg font-semibold tabular-nums ${cls}`}>
        {icon}
        {value}
      </div>
      <div className="text-[11.5px] text-muted">{label}</div>
    </div>
  )
}

function Skeleton() {
  return (
    <>
      <div className="flex items-center gap-2.5">
        <div className="h-6 w-28 animate-pulse rounded-full bg-default" />
        <div className="ml-auto h-3 w-20 animate-pulse rounded bg-default" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="h-[54px] animate-pulse rounded-[9px] bg-default" />
        <div className="h-[54px] animate-pulse rounded-[9px] bg-default" />
        <div className="h-[54px] animate-pulse rounded-[9px] bg-default" />
      </div>
      <div className="flex flex-col gap-1">
        <div className="h-3.5 w-3/4 animate-pulse rounded bg-default" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-default" />
      </div>
    </>
  )
}

export function ProjectTile({ path, name, home, isOpen, status, fetching, onOpen, onFetch, onRemove }: ProjectTileProps) {
  const missing = !!status && !status.exists
  const displayPath = home && (path === home || path.startsWith(home + '/')) ? '~' + path.slice(home.length) : path

  const parts: { label: string; count: number; cls?: string }[] = status
    ? [
        { label: 'conflicted', count: status.conflicted, cls: 'text-danger' },
        { label: 'staged', count: status.staged },
        { label: 'modified', count: status.modified },
        { label: 'untracked', count: status.untracked }
      ].filter((p) => p.count > 0)
    : []
  const dot = status ? (status.conflicted > 0 ? 'bg-danger' : uncommitted(status) > 0 ? 'bg-warning' : 'bg-accent') : 'bg-default'
  const noUpstream = !!status && !status.upstream
  const sync = status ? syncLabel(status) : null

  return (
    <div
      className={`group relative flex min-w-0 flex-col gap-3.5 rounded-[14px] border bg-surface p-4 shadow-surface transition-colors ${
        isOpen ? 'border-accent/40' : 'border-separator'
      } ${missing ? 'opacity-65' : 'hover:bg-surface-hover'}`}
    >
      {/* Header */}
      <div className="flex min-w-0 items-start gap-3">
        <button
          type="button"
          onClick={onOpen}
          disabled={missing}
          aria-label={`Open ${name} in a tab`}
          title={path}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] text-left after:absolute after:inset-0 after:rounded-[14px] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-focus"
        >
          <RepoTile name={name} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{name}</span>
              {isOpen && (
                <span className="flex-none rounded-full bg-accent-soft px-[7px] text-[11px] leading-[18px] font-medium text-accent-soft-foreground">
                  Open
                </span>
              )}
              {missing && (
                <span className="flex flex-none items-center gap-1 rounded-full bg-danger-soft px-[7px] text-[11px] leading-[18px] font-medium text-danger-soft-foreground">
                  <AlertCircle className="size-3" />
                  Not found
                </span>
              )}
            </div>
            <div className="truncate font-mono text-[11.5px] text-muted">{displayPath}</div>
          </div>
        </button>
        <div className="relative z-10 flex flex-none gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          {!missing && (
            <>
              <Tooltip delay={400}>
                <Button isIconOnly variant="ghost" size="sm" aria-label="Fetch" onPress={onFetch}>
                  <RefreshCw className={`size-4 ${fetching ? 'animate-spin' : ''}`} />
                </Button>
                <Tooltip.Content>Fetch</Tooltip.Content>
              </Tooltip>
              <Tooltip delay={400}>
                <Button isIconOnly variant="ghost" size="sm" aria-label="Show in file manager" onPress={() => window.api.openPath(path)}>
                  <FolderOpen className="size-4" />
                </Button>
                <Tooltip.Content>Show in file manager</Tooltip.Content>
              </Tooltip>
            </>
          )}
          <Tooltip delay={400}>
            <Button isIconOnly variant="ghost" size="sm" aria-label="Remove from Projects" onPress={onRemove}>
              <X className="size-4" />
            </Button>
            <Tooltip.Content>Remove from Projects</Tooltip.Content>
          </Tooltip>
        </div>
      </div>

      {missing ? (
        <div className="flex flex-1 flex-col justify-center gap-1 rounded-[10px] border border-dashed border-separator p-4 text-xs text-muted">
          <span className="font-semibold text-danger">Folder not found</span>
          It was moved or deleted. Remove it from Projects, or open it again from its new location.
        </div>
      ) : !status ? (
        <Skeleton />
      ) : (
        <>
          {/* Branch + sync */}
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full px-[9px] text-xs font-medium ${branchClass(status)}`}
            >
              <GitBranch className="size-[13px] flex-none" />
              <span className="truncate">{status.branch ?? '—'}</span>
            </span>
            {sync && <span className={`ml-auto flex-none text-xs font-medium ${sync.cls}`}>{sync.text}</span>}
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-2">
            <StatCell
              title="Commits to push"
              icon={<ArrowUp className="size-3.5" />}
              value={noUpstream ? '—' : String(status.ahead)}
              label="ahead"
              cls={!noUpstream && status.ahead > 0 ? 'text-accent' : 'text-muted'}
            />
            <StatCell
              title="Commits to pull"
              icon={<ArrowDown className="size-3.5" />}
              value={noUpstream ? '—' : String(status.behind)}
              label="behind"
              cls={!noUpstream && status.behind > 0 ? ORANGE : 'text-muted'}
            />
            <StatCell
              title="Uncommitted changes"
              icon={<FileDiff className="size-3.5" />}
              value={String(uncommitted(status))}
              label="changed"
              cls={uncommitted(status) > 0 ? 'text-warning' : 'text-muted'}
            />
          </div>

          {/* Working tree */}
          <div className="flex min-w-0 items-center gap-[7px] text-xs">
            <span className={`size-[7px] flex-none rounded-full ${dot}`} />
            {parts.length > 0 ? (
              <span className="truncate">
                {parts.map((p, i) => (
                  <span key={p.label}>
                    {i > 0 && ' · '}
                    <span className={p.cls}>
                      {p.count} {p.label}
                    </span>
                  </span>
                ))}
              </span>
            ) : (
              <span className="truncate text-muted">Working tree clean</span>
            )}
          </div>

          {/* Footer */}
          <div className="mt-auto flex min-w-0 flex-col gap-1 border-t border-separator pt-3">
            <div className={`truncate text-[13px] ${status.lastCommit ? '' : 'text-muted'}`}>
              {status.lastCommit ? status.lastCommit.subject : 'No commits yet'}
            </div>
            <div className="flex justify-between gap-2 text-[11.5px] text-muted">
              <span>{status.lastCommit ? timeAgo(status.lastCommit.time) : ''}</span>
              <span>{status.lastFetched ? `Fetched ${timeAgo(status.lastFetched)}` : 'Never fetched'}</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
