import { afterEach, describe, expect, it, vi } from 'vitest'

import { emptyPlanData } from '$lib/plan-base'
import type {
  Expense,
  Portfolio,
  ProfileInvestment,
  ProfileLiability,
  ProfileTangibleAsset,
} from '$lib/schemas'
import type { PortfolioStore } from '$lib/stores/portfolio.svelte'

import {
  isImportedPlanItem,
  removePlanItem,
  saveEditedPlanItem,
  upsertPlanItem,
} from './plan-items'

function inv(id: string, name = id): ProfileInvestment {
  return { id, name, balance: 100, apy: 5 }
}

/** A PortfolioStore whose update merges in place; nothing persists. */
function makePlan(overrides: Partial<Portfolio> = {}): PortfolioStore {
  const state: Portfolio = {
    id: 'plan-1',
    name: 'Plan',
    start_date: '2025-01-01',
    end_date: '2030-01-01',
    inflation_rate: 0,
    ...emptyPlanData(),
    base: emptyPlanData(),
    ...overrides,
  }
  return Object.assign(state, {
    update: (updates: Partial<Omit<Portfolio, 'id'>>) => Object.assign(state, updates),
    delete: () => {},
    toJSON: () => state,
  }) as unknown as PortfolioStore
}

describe('isImportedPlanItem', () => {
  const plan = makePlan({
    investments: [inv('a'), inv('b')],
    base: { ...emptyPlanData(), investments: [inv('a')] },
  })

  it('is true for an item the plan was created with', () => {
    expect(isImportedPlanItem(plan, 'investments', 'a')).toBe(true)
  })

  it('is false for an item added in the plan, in another list, or not saved yet', () => {
    expect(isImportedPlanItem(plan, 'investments', 'b')).toBe(false)
    expect(isImportedPlanItem(plan, 'liabilities', 'a')).toBe(false)
    expect(isImportedPlanItem(plan, 'investments', undefined)).toBe(false)
  })
})

describe('upsertPlanItem', () => {
  it('appends an item the plan does not have', () => {
    const plan = makePlan({ investments: [inv('i1')] })
    upsertPlanItem('investments', inv('i2'), plan)
    expect(plan.investments).toEqual([inv('i1'), inv('i2')])
  })

  it('replaces an item in place by id rather than appending a second copy', () => {
    const plan = makePlan({ investments: [inv('i1'), inv('i2')] })
    upsertPlanItem('investments', inv('i1', 'renamed'), plan)
    expect(plan.investments).toEqual([inv('i1', 'renamed'), inv('i2')])
  })

  it('never touches the base', () => {
    const plan = makePlan({
      investments: [inv('i1')],
      base: { ...emptyPlanData(), investments: [inv('i1')] },
    })
    upsertPlanItem('investments', inv('i1', 'renamed'), plan)
    expect(plan.base.investments).toEqual([inv('i1')])
  })
})

describe('a start of now', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Car loan',
    outstanding_balance: 12_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 1_000,
    remaining_term: 1,
    start: 'now',
  }

  it('is stored as the month the item is saved in', () => {
    vi.setSystemTime(new Date(2027, 2, 15))
    const plan = makePlan()
    upsertPlanItem('liabilities', loan, plan)
    expect(plan.liabilities[0]).toMatchObject({
      start: 'at_specific_date',
      start_year: 2027,
      start_month: 3,
    })
  })

  it('is stored as a month for an expense and for the purchase of an asset', () => {
    vi.setSystemTime(new Date(2027, 10, 1))
    const plan = makePlan()
    const rent: Expense = {
      id: 'e1',
      name: 'Rent',
      amount: 900,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'now',
      end: 'never',
      change_over_time: 'none',
    }
    const car: ProfileTangibleAsset = {
      id: 't1',
      name: 'Car',
      value: 20_000,
      status: 'fully_owned',
      purchase: 'now',
    }
    upsertPlanItem('expenses', rent, plan)
    upsertPlanItem('tangible_assets', car, plan)
    expect(plan.expenses[0]).toMatchObject({
      start: 'at_specific_date',
      start_year: 2027,
      start_month: 11,
    })
    expect(plan.tangible_assets[0]).toMatchObject({
      purchase: 'at_specific_date',
      purchase_year: 2027,
      purchase_month: 11,
    })
  })

  it('leaves any other start as it is', () => {
    const plan = makePlan()
    upsertPlanItem('liabilities', { ...loan, start: 'immediately' }, plan)
    expect(plan.liabilities[0]).toEqual({ ...loan, start: 'immediately' })
  })
})

describe('saveEditedPlanItem', () => {
  it('appends a new item as edited', () => {
    const plan = makePlan({ investments: [inv('i1')] })
    saveEditedPlanItem('investments', inv('i2'), undefined, plan)
    expect(plan.investments).toEqual([inv('i1'), inv('i2')])
  })

  it('applies only the fields edited in the dialog, keeping a change made meanwhile elsewhere', () => {
    const opened = inv('i1')
    // While the dialog was open, another tab changed the return.
    const plan = makePlan({ investments: [{ ...opened, apy: 7 }, inv('i2')] })
    saveEditedPlanItem('investments', { ...opened, name: 'renamed' }, opened, plan)
    expect(plan.investments).toEqual([{ ...opened, name: 'renamed', apy: 7 }, inv('i2')])
  })

  it('drops a stored field the dialog no longer writes, like an investment exit', () => {
    const opened: ProfileInvestment = { ...inv('i1'), exit: 'at_specific_date', exit_year: 2030 }
    const plan = makePlan({ investments: [opened] })
    // The investment dialog has no Exit field, so what it saves carries none.
    saveEditedPlanItem('investments', { ...inv('i1'), balance: 200 }, opened, plan)
    expect(plan.investments).toEqual([{ ...inv('i1'), balance: 200 }])
  })

  it('writes a field the dialog normalised together with the edited one that belongs to it', () => {
    // Legacy data stores the term in months; the dialog shows and saves years.
    const opened: ProfileLiability = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 1000,
      installment_frequency: 'monthly',
      annual_rate: 5,
      installment_amount: 100,
      remaining_term: 24,
      remaining_term_unit: 'months',
    }
    // While the dialog was open, another tab renamed the loan.
    const plan = makePlan({ liabilities: [{ ...opened, name: 'Mortgage' }] })
    const edited: ProfileLiability = { ...opened, remaining_term: 3, remaining_term_unit: 'years' }
    saveEditedPlanItem('liabilities', edited, opened, plan)
    expect(plan.liabilities).toEqual([{ ...edited, name: 'Mortgage' }])
  })

  it('saves the item as edited when the plan no longer has it', () => {
    const opened = inv('i1')
    const plan = makePlan({ investments: [inv('i2')] })
    saveEditedPlanItem('investments', { ...opened, name: 'renamed' }, opened, plan)
    expect(plan.investments).toEqual([inv('i2'), { ...opened, name: 'renamed' }])
  })
})

describe('removePlanItem', () => {
  it('drops the item from the plan and leaves the base alone', () => {
    const plan = makePlan({
      investments: [inv('i1'), inv('i2')],
      base: { ...emptyPlanData(), investments: [inv('i1')] },
    })
    removePlanItem('investments', 'i1', plan)
    expect(plan.investments).toEqual([inv('i2')])
    expect(plan.base.investments).toEqual([inv('i1')])
  })
})
