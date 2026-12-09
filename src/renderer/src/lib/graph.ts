import { classify, FLOW_DEFAULTS, type FlowConfig } from './gitflow'
import type { Commit } from './types'

/**
 * A lane is an edge on its way down to a parent commit.
 * It starts at `child` and stays in its column until it reaches `target`.
 */
export interface Lane {
  target: string // parent hash this edge is going to
  child: string // hash of the commit the edge starts at
  k: number // index of target in child.parents (0 = first parent)
}

export interface GraphRow {
  col: number // column of this commit's node
  tip: boolean // no lane was waiting for this commit
  before: (Lane | null)[] // lanes entering the row from above
  after: (Lane | null)[] // lanes leaving the row downward
  outs: { k: number; slot: number }[] // edges that start at this node: parent k leaves in column `slot`
}

/**
 * Lane assignment for a commit list in display order (newest first).
 * Every lane carries one edge all the way down to its parent's node, so a
 * lane never bends into another column and tips have no line above them.
 */
export function layoutGraph(commits: Commit[]): { rows: GraphRow[]; maxLanes: number } {
  let lanes: (Lane | null)[] = []
  let maxLanes = 1
  const rows: GraphRow[] = []
  for (let ci = 0; ci < commits.length; ci++) {
    const c = commits[ci]
    const incoming: number[] = []
    for (let i = 0; i < lanes.length; i++) if (lanes[i]?.target === c.hash) incoming.push(i)

    let col: number
    let tip: boolean
    if (incoming.length) {
      col = incoming[0]
      tip = false
    } else {
      tip = true
      const free = lanes.indexOf(null)
      if (free === -1) {
        col = lanes.length
        lanes.push(null)
      } else {
        col = free
      }
    }

    const before = lanes.slice()
    // A tip lands on a free slot, which the slice may not have reached yet.
    while (before.length <= col) before.push(null)

    // Free every lane that arrived here; lanes never move to another column.
    for (const i of incoming) lanes[i] = null

    const outs: { k: number; slot: number }[] = []
    const nextHash = commits[ci + 1]?.hash
    for (let k = 0; k < c.parents.length; k++) {
      const p = c.parents[k]
      if (k === 0) {
        // The first parent takes this commit's own column, even when another
        // lane is already heading for the same commit: the edges run in
        // parallel and meet at the parent's node.
        lanes[col] = { target: p, child: c.hash, k }
        outs.push({ k, slot: col })
        continue
      }
      // When the parent is the very next commit and a lane is already heading
      // for it, join that lane instead of opening a column that would bend out
      // and straight back (a visible bump).
      const existing = nextHash === p ? lanes.findIndex((l) => l?.target === p) : -1
      if (existing !== -1) {
        // The existing lane keeps its own edge; this one just arrives in it.
        outs.push({ k, slot: existing })
        continue
      }
      let slot: number
      const free = lanes.findIndex((l, i) => i > col && l === null)
      if (free !== -1) {
        slot = free
      } else {
        slot = lanes.length
        lanes.push(null)
      }
      lanes[slot] = { target: p, child: c.hash, k }
      outs.push({ k, slot })
    }

    const after = lanes.slice()
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop()
    rows.push({ col, tip, before, after, outs })
    maxLanes = Math.max(maxLanes, before.length, after.length, col + 1)
  }
  return { rows, maxLanes }
}

export const LANE_W = 16
export const ROW_H = 28

export const laneX = (i: number): number => LANE_W / 2 + i * LANE_W + 4

export type BranchRole = 'develop' | 'main' | 'release' | 'hotfix' | 'feature' | 'other'

export interface BranchInfo {
  key: string // stable identity (branch name, remote ref, lane name or anon:<hash>)
  name: string // display name, with any remote prefix stripped
  role: BranchRole
  color: string // CSS value, e.g. 'var(--lane-develop)'
}

/** Stable string hash, so a branch keeps its colour between reloads. */
const keyHash = (s: string): number => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h >>> 0
}

const stripRemote = (name: string): string => {
  const i = name.indexOf('/')
  return i >= 0 ? name.slice(i + 1) : name
}

const roleFor = (key: string, name: string, flow: FlowConfig | null): BranchRole => {
  const cfg = flow ?? FLOW_DEFAULTS
  if (key.startsWith('lane:')) return 'feature'
  if (name === cfg.develop) return 'develop'
  if (name === cfg.main || name === 'main' || name === 'master') return 'main'
  const cls = classify(name, cfg)
  if (cls) return cls.type
  return 'other'
}

const colorFor = (key: string, role: BranchRole): string => {
  if (role === 'develop' || role === 'main' || role === 'release' || role === 'hotfix') return `var(--lane-${role})`
  return `var(--lane-${(keyHash(key) % 6) + 1})`
}

/**
 * Assign every loaded commit to a branch, so its node and the edges leading to
 * it can be coloured by branch rather than by graph column.
 * Commits are newest first; `head` is the current branch name when known.
 */
export function assignBranches(commits: Commit[], flow: FlowConfig | null, head: string | null): Map<string, BranchInfo> {
  const index = new Map<string, number>()
  for (let i = 0; i < commits.length; i++) index.set(commits[i].hash, i)
  const assigned = new Map<string, BranchInfo>()
  const cfg = flow ?? FLOW_DEFAULTS

  const make = (key: string, name: string): BranchInfo => {
    const role = roleFor(key, name, flow)
    return { key, name, role, color: colorFor(key, role) }
  }

  // Follow first parents from `start`, assigning the branch to every commit
  // that is loaded and not already claimed.
  const walk = (start: string | null, info: BranchInfo) => {
    let h = start
    while (h) {
      const i = index.get(h)
      if (i === undefined || assigned.has(h)) return
      assigned.set(h, info)
      h = commits[i].parents[0] ?? null
    }
  }
  const walkName = (key: string, name: string, start: string | null) => {
    if (start !== null) walk(start, make(key, name))
  }

  // Collect branch tips from the ref labels.
  const localTips = new Map<string, string>()
  const remoteTips: { name: string; hash: string }[] = []
  let headTip: string | null = null
  let headBranch: string | null = null
  for (const c of commits) {
    for (const r of c.refs) {
      if (r.kind === 'local') {
        if (!localTips.has(r.name)) localTips.set(r.name, c.hash)
      } else if (r.kind === 'remote') {
        remoteTips.push({ name: r.name, hash: c.hash })
      } else if (r.kind === 'head' && headTip === null) {
        headTip = c.hash
        // The HEAD label itself is named "HEAD"; the branch is the local ref on the same commit.
        const local = c.refs.find((x) => x.kind === 'local')
        headBranch = local ? local.name : null
      }
    }
  }

  // Branch tips in priority order: develop, main, HEAD, other locals, remotes.
  walkName(cfg.develop, cfg.develop, localTips.get(cfg.develop) ?? null)
  for (const n of [cfg.main, 'main', 'master']) {
    if (n && localTips.has(n)) {
      walkName(n, n, localTips.get(n)!)
      break
    }
  }
  const headName = headBranch ?? head
  if (headName) walkName(headName, headName, localTips.get(headName) ?? headTip)
  for (const name of [...localTips.keys()].sort()) walkName(name, name, localTips.get(name)!)
  for (const r of remoteTips) {
    const local = stripRemote(r.name)
    if (localTips.has(local)) continue
    walkName(r.name, local, r.hash)
  }

  // Merged branches that are not named by a ref (deleted features, lane branches).
  for (const c of commits) {
    if (c.parents.length < 2) continue
    const lane = /^Merge lane: (.+)$/.exec(c.subject)
    const merged = /Merge (?:branch|remote-tracking branch|tag) '([^']+)'/.exec(c.subject)
    const remoteMerge = /^Merge remote-tracking branch/.test(c.subject)
    c.parents.forEach((p, k) => {
      if (k === 0) return
      if (!index.has(p) || assigned.has(p)) return
      if (lane) {
        walkName(`lane:${lane[1]}`, lane[1], p)
      } else if (merged) {
        const name = remoteMerge ? stripRemote(merged[1]) : merged[1]
        walkName(name, name, p)
      } else {
        walkName(p.slice(0, 7), p.slice(0, 7), p)
      }
    })
  }

  // Anything still left: its own first-parent chain.
  for (const c of commits) {
    if (assigned.has(c.hash)) continue
    walk(c.hash, make(`anon:${c.hash}`, c.hash.slice(0, 7)))
  }

  return assigned
}
