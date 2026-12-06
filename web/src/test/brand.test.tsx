import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Brand } from '../components/Brand'
import { Mascot } from '../components/Mascot'

describe('Brand and Mascot', () => {
  it('names the brand once, with the head of Terrier as a decorative image', () => {
    const { container } = render(<Brand />)
    expect(screen.getByLabelText('Terrier Hub')).toHaveTextContent('Terrier Hub')
    const head = container.querySelector('img')!
    expect(head).toHaveAttribute('src', '/brand/terrier-head.png')
    expect(head).toHaveAttribute('alt', '')
    expect(head).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps only the head when compact', () => {
    render(<Brand compact />)
    expect(screen.getByLabelText('Terrier Hub')).toHaveTextContent('')
  })

  it('shows a mascot scene hidden from assistive technology, with its size reserved', () => {
    const { container } = render(<Mascot scene="read" className="w-36" />)
    const wrapper = container.firstElementChild!
    expect(wrapper).toHaveAttribute('aria-hidden', 'true')
    expect(wrapper).toHaveClass('mascot', 'w-36')
    const image = wrapper.querySelector('img')!
    expect(image).toHaveAttribute('src', '/images/mascot/read.webp')
    expect(image).toHaveAttribute('width', '480')
    expect(image).toHaveAttribute('height', '445')
    expect(screen.queryByRole('img')).toBeNull()
  })
})
