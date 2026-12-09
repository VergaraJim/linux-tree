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
  for (const c of commits) {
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
    c.parents.forEach((p, k) => {
      let slot: number
      if (k === 0) {
        // The first parent takes this commit's own column, even when another
        // lane is already heading for the same commit: the edges run in
        // parallel and meet at the parent's node.
        slot = col
      } else {
        const free = lanes.findIndex((l, i) => i > col && l === null)
        if (free !== -1) {
          slot = free
        } else {
          slot = lanes.length
          lanes.push(null)
        }
      }
      lanes[slot] = { target: p, child: c.hash, k }
      outs.push({ k, slot })
    })

    const after = lanes.slice()
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop()
    rows.push({ col, tip, before, after, outs })
    maxLanes = Math.max(maxLanes, before.length, after.length, col + 1)
  }
  return { rows, maxLanes }
}

export const LANE_W = 16
export const ROW_H = 28
export const LANE_COLORS = ['#3ecf7f', '#ff9f1c', '#4fa3ff', '#d36ad6', '#e5605a', '#3cc6c6', '#c8c84a', '#9a8cff']

export const laneX = (i: number): number => LANE_W / 2 + i * LANE_W + 4
export const laneColor = (i: number): string => LANE_COLORS[i % LANE_COLORS.length]
