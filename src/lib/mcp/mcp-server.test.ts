import { Client } from '@modelcontextprotocol/sdk/client'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import storageKeys from '$lib/storage-keys'
import { appStore } from '$lib/stores/app.svelte'

import { createKalkulMcpServer } from './mcp-server'

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean }

const EMPTY = {
  cash_amount: 0,
  investments: [],
  tangible_assets: [],
  liabilities: [],
  incomes: [],
  expenses: [],
  transfers: [],
}

const PORTFOLIO = {
  id: 'p1',
  name: 'Retire early',
  start_date: '2026-01-01',
  end_date: '2028-12-31',
  inflation_rate: 2,
  ...EMPTY,
  base: EMPTY,
}

const etf = { id: 'etf', name: 'ETF', balance: 100, apy: 5 }

describe('createKalkulMcpServer', () => {
  let backing: Map<string, string>
  let client: Client

  async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    return (await client.callTool({ name, arguments: args })) as ToolResult
  }

  function json(result: ToolResult): unknown {
    return JSON.parse(result.content[0]?.text ?? 'null')
  }

  beforeEach(async () => {
    backing = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (backing.has(key) ? backing.get(key) : undefined),
      setItem: (key: string, value: string) => {
        backing.set(key, value)
      },
      removeItem: (key: string) => {
        backing.delete(key)
      },
    })
    appStore.importBackup(
      JSON.stringify({ profile: { name: 'Jane', email: '' }, portfolios: [PORTFOLIO] }),
    )

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await createKalkulMcpServer().connect(serverTransport)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(clientTransport)
  })

  afterEach(async () => {
    await client.close()
    appStore.clear()
    vi.unstubAllGlobals()
  })

  it('lists the eight tools', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_portfolio',
      'delete_portfolio',
      'get_data',
      'get_projection',
      'remove_plan_item',
      'update_portfolio',
      'update_profile',
      'upsert_plan_item',
    ])
  })

  it('get_data returns the profile and portfolios', async () => {
    expect(json(await call('get_data'))).toEqual({
      profile: { name: 'Jane', email: '' },
      portfolios: [PORTFOLIO],
    })
  })

  it('update_profile changes the store and localStorage', async () => {
    const result = await call('update_profile', { name: 'Test' })
    expect(result.isError).toBeUndefined()
    expect(appStore.profile.name).toBe('Test')
    expect(JSON.parse(backing.get(storageKeys.DATA) ?? '{}').profile.name).toBe('Test')
  })

  it('update_profile rejects invalid input', async () => {
    const result = await call('update_profile', { name: 123 })
    expect(result.isError).toBe(true)
    expect(appStore.profile.name).toBe('Jane')
  })

  it('add_portfolio returns an id that is in the store, and the plan starts as a copy of the profile', async () => {
    await call('update_profile', { cash_amount: 50, investments: [etf] })
    const { id } = json(
      await call('add_portfolio', { ...PORTFOLIO, id: undefined, name: 'New' }),
    ) as {
      id: string
    }
    expect(appStore.portfolios.map((p) => p.id)).toContain(id)
    const plan = appStore.portfolios.find((p) => p.id === id)
    expect(plan?.name).toBe('New')
    expect(plan?.cash_amount).toBe(50)
    expect(plan?.investments).toEqual([etf])
    expect(plan?.base.investments).toEqual([etf])
  })

  it('update_portfolio updates by id and errors on unknown id', async () => {
    await call('update_portfolio', { id: 'p1', name: 'Renamed' })
    expect(appStore.portfolios[0]?.name).toBe('Renamed')

    const result = await call('update_portfolio', { id: 'nope', name: 'x' })
    expect(result.isError).toBe(true)
  })

  it('delete_portfolio removes by id and errors on unknown id', async () => {
    expect((await call('delete_portfolio', { id: 'nope' })).isError).toBe(true)
    await call('delete_portfolio', { id: 'p1' })
    expect(appStore.portfolios).toEqual([])
  })

  it('upsert_plan_item puts the item on the plan and leaves financial data alone', async () => {
    await call('update_profile', { investments: [etf] })
    const result = await call('upsert_plan_item', {
      portfolio_id: 'p1',
      list: 'investments',
      item: { ...etf, balance: 900 },
    })
    expect(result.isError).toBeUndefined()
    expect(appStore.portfolios[0]?.investments).toEqual([{ ...etf, balance: 900 }])
    expect(appStore.profile.investments).toEqual([etf])
  })

  it('upsert_plan_item takes a transfer, whose shape another list would also accept', async () => {
    const transfer = {
      id: 't1',
      name: 'Monthly ETF',
      from_asset_id: 'cash',
      to_asset_id: 'etf',
      amount: 500,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const result = await call('upsert_plan_item', {
      portfolio_id: 'p1',
      list: 'transfers',
      item: transfer,
    })
    expect(result.isError).toBeUndefined()
    expect(appStore.portfolios[0]?.transfers).toEqual([transfer])
  })

  it('upsert_plan_item validates the item against the list it is for', async () => {
    const result = await call('upsert_plan_item', {
      portfolio_id: 'p1',
      list: 'liabilities',
      item: etf,
    })
    expect(result.isError).toBe(true)
    expect(appStore.portfolios[0]?.liabilities).toEqual([])
  })

  it('remove_plan_item drops the item from the plan without touching financial data', async () => {
    await call('update_profile', { investments: [etf] })
    await call('upsert_plan_item', { portfolio_id: 'p1', list: 'investments', item: etf })
    await call('remove_plan_item', { portfolio_id: 'p1', list: 'investments', id: 'etf' })
    expect(appStore.portfolios[0]?.investments).toEqual([])
    expect(appStore.profile.investments).toEqual([etf])
  })

  it('remove_plan_item keeps the loans that repaid a removed loan, or removes them when told to', async () => {
    const loan = {
      id: 'old',
      name: 'Old',
      outstanding_balance: 1200,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 100,
      remaining_term: 5,
    }
    const next = { ...loan, id: 'next', name: 'Next', outstanding_balance: 0, repays_ids: ['old'] }
    const put = async () => {
      for (const item of [loan, next])
        await call('upsert_plan_item', { portfolio_id: 'p1', list: 'liabilities', item })
    }
    await put()
    await call('remove_plan_item', { portfolio_id: 'p1', list: 'liabilities', id: 'old' })
    // Both start with the plan, so Next borrowed the 1,100 left after the first installment.
    expect(appStore.portfolios[0]?.liabilities).toEqual([
      { ...loan, id: 'next', name: 'Next', outstanding_balance: 1100, installment_amount: 18.33 },
    ])

    await call('remove_plan_item', { portfolio_id: 'p1', list: 'liabilities', id: 'next' })
    await put()
    await call('remove_plan_item', {
      portfolio_id: 'p1',
      list: 'liabilities',
      id: 'old',
      repaying_loans: 'remove',
    })
    expect(appStore.portfolios[0]?.liabilities).toEqual([])
  })

  it('upsert_plan_item rejects a second loan that repays the same loan', async () => {
    const loan = {
      id: 'old',
      name: 'Old',
      outstanding_balance: 1200,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 100,
      remaining_term: 5,
    }
    const put = (item: object) =>
      call('upsert_plan_item', { portfolio_id: 'p1', list: 'liabilities', item })
    await put(loan)
    await put({ ...loan, id: 'next', repays_ids: ['old'] })
    const rejected = await put({ ...loan, id: 'other', repays_ids: ['old'] })
    expect(rejected.isError).toBe(true)
    expect(appStore.portfolios[0]?.liabilities.map((l) => l.id)).toEqual(['old', 'next'])
  })

  it('get_projection returns yearly rows and no error for a plan that pays for itself', async () => {
    const run = json(await call('get_projection', { portfolio_id: 'p1' })) as {
      years: { year: number }[]
      error?: unknown
    }
    expect(run.years.length).toBe(3)
    expect(run.years[0]?.year).toBe(2026)
    expect(run.error).toBeUndefined()
  })

  it('get_projection gives no runway without outflows and null when the money never runs out', async () => {
    type Run = { years: Record<string, unknown>[] }
    const flow = {
      schedule: 'recurring',
      frequency: 'yearly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const empty = json(await call('get_projection', { portfolio_id: 'p1' })) as Run
    expect('runwayYears' in empty.years[0]).toBe(false)
    expect('fiPercent' in empty.years[0]).toBe(false)

    await call('upsert_plan_item', {
      portfolio_id: 'p1',
      list: 'expenses',
      item: { ...flow, id: 'rent', name: 'Rent', amount: 12_000 },
    })
    await call('upsert_plan_item', {
      portfolio_id: 'p1',
      list: 'incomes',
      item: { ...flow, id: 'salary', name: 'Salary', amount: 30_000 },
    })
    // The first year closes on 18,000 of cash; without income counted that
    // pays the 12,000 a year for a year and a half.
    const draining = json(await call('get_projection', { portfolio_id: 'p1' })) as Run
    expect(draining.years[0].runwayYears).toBe(1.5)

    await call('update_profile', { runway_include_income: true })
    const covered = json(await call('get_projection', { portfolio_id: 'p1' })) as Run
    // JSON has no Infinity: a runway that never ends is serialised as null.
    expect(covered.years[0].runwayYears).toBeNull()
  })
})
