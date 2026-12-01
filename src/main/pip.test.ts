import { describe, expect, it, vi } from 'vitest'

const screenMock = {}
vi.mock('electron', () => ({ screen: screenMock }))
const { pipBounds, usableBounds, keepOnTop, togglePipVisibility, initPipSystem, setPip, PIP_HOTKEY } = await import('./pip')

describe('pipBounds', () => {
  it('phone: portrait box in the bottom-right corner that fits the work area', () => {
    expect(pipBounds({ x: 0, y: 0, width: 1920, height: 1040 })).toEqual({ x: 1500, y: 314, width: 404, height: 710 })
    const small = pipBounds({ x: 100, y: 0, width: 1280, height: 600 })
    expect(small.height).toBe(568)
    expect(small.width).toBe(Math.round((404 * 568) / 710))
    expect(small.x + small.width).toBe(100 + 1280 - 16)
  })
  it('reuses a remembered box only while it is still on a display and not too small', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 }
    const r = { x: 100, y: 100, width: 640, height: 400 }
    expect(usableBounds(r, [area])).toEqual(r)
    expect(usableBounds({ ...r, x: 3000 }, [area])).toBeNull() // that monitor is gone
    expect(usableBounds({ ...r, width: 50 }, [area])).toBeNull()
    expect(usableBounds({ x: 'a' }, [area])).toBeNull()
    expect(usableBounds(undefined, [area])).toBeNull()
  })
})

const fakeWin = (o: { visible?: boolean; focused?: boolean } = {}) => {
  const w = { visible: o.visible ?? true, focused: o.focused ?? false, destroyed: false, on: vi.fn(), calls: [] as string[] }
  return Object.assign(w, {
    isDestroyed: () => w.destroyed,
    isVisible: () => w.visible,
    isFocused: () => w.focused,
    hide: () => w.calls.push('hide'),
    show: () => w.calls.push('show'),
    focus: () => w.calls.push('focus'),
    setAlwaysOnTop: vi.fn(),
    setVisibleOnAllWorkspaces: vi.fn(),
    setOpacity: vi.fn(),
    getBounds: () => ({ x: 0, y: 0, width: 400, height: 700 }),
    destroy: vi.fn()
  })
}

describe('keepOnTop', () => {
  it('uses the highest level so borderless-fullscreen apps do not cover CiP', () => {
    const w = fakeWin()
    keepOnTop(w as never, 'win32')
    expect(w.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
    expect(w.setVisibleOnAllWorkspaces).not.toHaveBeenCalled()
  })
  it('on macOS it also shows over full-screen Spaces and restores the Dock icon', () => {
    const w = fakeWin()
    const dock = vi.fn()
    keepOnTop(w as never, 'darwin', dock)
    expect(w.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, { visibleOnFullScreen: true })
    expect(dock).toHaveBeenCalled()
  })
})

describe('togglePipVisibility', () => {
  it('shows and focuses a hidden or unfocused CiP; a focused one hides', () => {
    const hidden = fakeWin({ visible: false })
    togglePipVisibility(hidden as never)
    expect(hidden.calls).toEqual(['show', 'focus'])
    const behind = fakeWin({ visible: true, focused: false })
    togglePipVisibility(behind as never)
    expect(behind.calls).toEqual(['show', 'focus'])
    const front = fakeWin({ visible: true, focused: true })
    togglePipVisibility(front as never)
    expect(front.calls).toEqual(['hide'])
  })
  it('ignores a destroyed window', () => {
    const w = fakeWin()
    w.destroyed = true
    togglePipVisibility(w as never)
    expect(w.calls).toEqual([])
  })
})

describe('CiP hotkey lifecycle', () => {
  const main = () => ({ isDestroyed: () => false, hide: vi.fn(), show: vi.fn(), focus: vi.fn(), getBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }), getNormalBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) })
  const area = { x: 0, y: 0, width: 1920, height: 1040 }
  it('is held only while CiP is open, survives a size switch and is released on leaving', () => {
    const register = vi.fn(() => true)
    const unregister = vi.fn()
    initPipSystem({ register, unregister })
    ;(screenMock as { getDisplayMatching: unknown }).getDisplayMatching = () => ({ workArea: area })
    ;(screenMock as { getAllDisplays: unknown }).getAllDisplays = () => [{ workArea: area }]
    const make = () => fakeWin() as never
    const m = main() as never
    setPip(m, 'phone', make)
    expect(register).toHaveBeenCalledTimes(1)
    expect(register).toHaveBeenLastCalledWith(PIP_HOTKEY, expect.any(Function))
    setPip(m, 'normal', make) // replaces the window: released, then registered again for the new one
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(register).toHaveBeenCalledTimes(2)
    setPip(m, 'off', make)
    expect(unregister).toHaveBeenCalledTimes(2)
  })
  it('works without the hotkey when another app owns it', () => {
    initPipSystem({ register: () => false, unregister: vi.fn() })
    const w = fakeWin()
    expect(() => setPip(main() as never, 'phone', () => w as never)).not.toThrow()
    setPip(main() as never, 'off', () => w as never)
  })
})
