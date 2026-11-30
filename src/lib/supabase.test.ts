import { afterEach, expect, it, vi } from 'vitest'
import { getSupabase } from './supabase'

vi.mock('./config', () => ({
  appConfig: {
    ok: true,
    config: {
      supabaseUrl: 'https://new-project.supabase.co',
      supabaseAnonKey: 'synthetic-public-key',
      gameSlug: 'practice',
      usingLocalDefaults: false,
    },
  },
}))

afterEach(() => {
  localStorage.removeItem('figillion-auth')
  vi.restoreAllMocks()
})

it('uses the configured project’s auth storage after a Supabase cutover', async () => {
  localStorage.setItem('figillion-auth', 'synthetic old project session')
  const reads = vi.spyOn(Storage.prototype, 'getItem')
  const client = getSupabase()
  if (!client) throw new Error('The test project should be configured')

  const { data, error } = await client.auth.getSession()

  expect(error).toBeNull()
  expect(data.session).toBeNull()
  expect(reads).toHaveBeenCalledWith('sb-new-project-auth-token')
  expect(reads).not.toHaveBeenCalledWith('figillion-auth')
})

