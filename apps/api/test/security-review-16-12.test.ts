import type { Request, Response } from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../src/common/errors'
import { googleFetch } from '../src/modules/auth/auth.service'
import { FailedAuthLimiter } from '../src/modules/payments/callback-log-budget'
import { PaymeController } from '../src/modules/payments/payme/payme.controller'
import { PAYME, PaymeError, type PaymeService } from '../src/modules/payments/payme/payme.service'
import type { PrismaService } from '../src/infra/prisma/prisma.service'
import { testEnv } from './helpers'

describe('security review 16.12 №3: failed Payme sign-ins are limited per address', () => {
  it('blocks an address after maxFailures wrong passwords until the window ends; other addresses go on', () => {
    const limiter = new FailedAuthLimiter(3, 60_000)
    const now = 1_000_000
    for (let i = 0; i < 3; i++) {
      expect(limiter.blocked('203.0.113.1', now)).toBe(false)
      limiter.fail('203.0.113.1', now)
    }
    expect(limiter.blocked('203.0.113.1', now)).toBe(true)
    expect(limiter.blocked('203.0.113.2', now)).toBe(false)
    expect(limiter.blocked('203.0.113.1', now + 60_001)).toBe(false)
    limiter.fail('203.0.113.1', now + 60_001)
    expect(limiter.blocked('203.0.113.1', now + 60_001)).toBe(false)
  })

  it('the controller stops checking the password of an address past the limit, and answers -32504 over HTTP 200', async () => {
    const authenticate = vi.fn(() => { throw new PaymeError(PAYME.UNAUTHORIZED, { ru: 'x', uz: 'x', en: 'x' }) })
    const payme = { authenticate } as unknown as PaymeService
    const prisma = { client: { providerCallbackLog: { create: vi.fn(async () => ({})) } } } as unknown as PrismaService
    const controller = new PaymeController(payme, prisma, testEnv())
    const sent: string[] = []
    const res = { status: () => res, type: () => res, send: (b: string) => { sent.push(b); return res } } as unknown as Response
    const req = (ip: string) => ({ method: 'POST', ip, body: { method: 'CheckPerformTransaction', params: {}, id: 1 } }) as unknown as Request
    for (let i = 0; i < 25; i++) await controller.rpc(req('198.51.100.5'), res, 'Basic bad')
    expect(authenticate).toHaveBeenCalledTimes(20)
    expect(sent.every((b) => JSON.parse(b).error.code === PAYME.UNAUTHORIZED)).toBe(true)
    // Another address is still checked.
    await controller.rpc(req('198.51.100.6'), res, 'Basic bad')
    expect(authenticate).toHaveBeenCalledTimes(21)
  })

  it('never limits an address on PAYME_ALLOWED_IPS (Payme\'s own tests send wrong passwords on purpose)', async () => {
    const authenticate = vi.fn(() => { throw new PaymeError(PAYME.UNAUTHORIZED, { ru: 'x', uz: 'x', en: 'x' }) })
    const prisma = { client: { providerCallbackLog: { create: vi.fn(async () => ({})) } } } as unknown as PrismaService
    const controller = new PaymeController({ authenticate } as unknown as PaymeService, prisma, { ...testEnv(), PAYME_ALLOWED_IPS: ['185.234.113.1'] })
    const res = { status: () => res, type: () => res, send: () => res } as unknown as Response
    const req = { method: 'POST', ip: '185.234.113.1', body: { method: 'CheckPerformTransaction', params: {}, id: 1 } } as unknown as Request
    for (let i = 0; i < 25; i++) await controller.rpc(req, res, 'Basic bad')
    expect(authenticate).toHaveBeenCalledTimes(25)
  })
})

describe('security review 16.12 №10: calls to Google have a timeout', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('passes an abort signal and turns a hang or a network failure into 503', async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    }))
    vi.stubGlobal('fetch', fetchMock)
    const err = await googleFetch('https://oauth2.googleapis.com/token', { method: 'POST' }, 20).catch((e: unknown) => e)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' })
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).getStatus()).toBe(503)
  })

  it('returns Google\'s answer as is when it comes in time', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 })))
    const res = await googleFetch('https://oauth2.googleapis.com/tokeninfo?id_token=x')
    expect(await res.json()).toEqual({ ok: true })
  })
})
