import { describe, expect, it } from 'vitest'
import { activeDirectoriesKey, collectActiveDirectories, collectPresenceDirectories } from './activeScope'

describe('collectActiveDirectories', () => {
  it('includes saved project directories in the active scope', () => {
    expect(
      collectActiveDirectories({
        routeDirectory: '/workspace/current',
        currentDirectory: '/workspace/current',
        paneDirectories: ['/workspace/split-pane'],
        projectDirectories: ['/workspace/current', '/workspace/project-a', '/workspace/project-b'],
      }),
    ).toEqual(['/workspace/current', '/workspace/split-pane', '/workspace/project-a', '/workspace/project-b'])
  })

  it('deduplicates directories across different path styles', () => {
    expect(
      collectActiveDirectories({
        routeDirectory: 'E:/Dev/Repo',
        currentDirectory: 'e:\\dev\\repo',
        paneDirectories: ['E:/dev/other'],
        projectDirectories: ['e:/DEV/repo', 'E:\\DEV\\OTHER', 'E:/dev/third'],
      }),
    ).toEqual(['E:/Dev/Repo', 'E:/dev/other', 'E:/dev/third'])
  })
})

describe('activeDirectoriesKey', () => {
  it('is stable across array identity and order changes with equal content', () => {
    expect(activeDirectoriesKey(['/one', '/two'])).toBe(activeDirectoriesKey(['/two', '/one']))
  })

  it('normalizes path styles before comparing', () => {
    expect(activeDirectoriesKey(['E:\\Dev\\Repo'])).toBe(activeDirectoriesKey(['e:/dev/repo/']))
  })

  it('changes when content changes', () => {
    expect(activeDirectoriesKey(['/one'])).not.toBe(activeDirectoriesKey(['/one', '/two']))
  })

  it('returns an empty key for empty or undefined lists', () => {
    expect(activeDirectoriesKey([])).toBe('')
    expect(activeDirectoriesKey(undefined)).toBe('')
  })
})

describe('collectPresenceDirectories', () => {
  it('returns only route, current, and pane directories', () => {
    expect(
      collectPresenceDirectories({
        routeDirectory: '/workspace/current',
        currentDirectory: '/workspace/current',
        paneDirectories: ['/workspace/split-pane'],
      }),
    ).toEqual(['/workspace/current', '/workspace/split-pane'])
  })

  it('omits directories that are only saved, not visited', () => {
    const active = collectActiveDirectories({
      routeDirectory: '/workspace/current',
      currentDirectory: '/workspace/current',
      projectDirectories: ['/workspace/current', '/workspace/saved-only'],
    })
    const presence = collectPresenceDirectories({
      routeDirectory: '/workspace/current',
      currentDirectory: '/workspace/current',
    })

    expect(active).toContain('/workspace/saved-only')
    expect(presence).not.toContain('/workspace/saved-only')
  })
})
