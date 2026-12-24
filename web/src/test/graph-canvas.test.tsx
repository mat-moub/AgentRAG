import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForceGraphProps } from 'react-force-graph-2d'
import { GraphCanvas } from '../features/wiki/GraphCanvas'
import type { DrawnNode, GraphLink } from '../features/wiki/graphDrawing'

// jsdom has no canvas: the library is replaced by a record of what it is asked to draw.
let props: ForceGraphProps<DrawnNode, GraphLink>
vi.mock('react-force-graph-2d', () => ({ default: (given: ForceGraphProps<DrawnNode, GraphLink>) => { props = given; return null } }))

const node = (id: string, kind = 'feature'): DrawnNode => ({ id, label: id, kind, summary: null, degree: 1 })
const nodes = [node('a'), node('b'), node('c'), node('d'), node('file', 'code-file')]
const links: GraphLink[] = [{ source: 'a', target: 'b', kind: 'uses' }, { source: 'c', target: 'd', kind: 'uses' }]
const palette = { '--color-chart-teal': '#000000' }
const colour = (link: GraphLink) => (props.linkColor as (link: GraphLink) => string)(link)

describe('graph canvas', () => {
  const onOpenPage = vi.fn()
  beforeEach(() => {
    onOpenPage.mockClear()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    render(<GraphCanvas data={{ nodes, links }} byId={new Map(nodes.map(item => [item.id, item]))} selected="a" palette={palette} empty={false} onOpenPage={onOpenPage} />)
  })

  it('fades the links away from the hovered page, and stops once the pointer has left', () => {
    const frame = screen.getByRole('img')
    const atRest = colour(links[1])

    fireEvent.pointerEnter(frame)
    act(() => props.onNodeHover!(nodes[0], null))
    expect(colour(links[0])).toBe(atRest)
    expect(colour(links[1])).not.toBe(atRest)

    fireEvent.pointerLeave(frame)
    expect(colour(links[1])).toBe(atRest)
    // After a tap, the library still tells of the page under the finger that has gone.
    act(() => props.onNodeHover!(nodes[0], null))
    expect(colour(links[1])).toBe(atRest)
  })

  it('opens the clicked page, but not the files behind the pages', () => {
    const click = (item: DrawnNode) => act(() => props.onNodeClick!(item, new MouseEvent('click')))
    click(nodes[4])
    expect(onOpenPage).not.toHaveBeenCalled()
    click(nodes[1])
    expect(onOpenPage).toHaveBeenCalledWith('b')
  })
})
