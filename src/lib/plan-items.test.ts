import { describe, expect, it } from 'vitest'

import { emptyPlanData } from '$lib/plan-base'
import type {
  Expense,
  Portfolio,
  Profile,
  ProfileInvestment,
  ProfileLiability,
  ProfileTangibleAsset,
} from '$lib/schemas'
import type { PortfolioStore } from '$lib/stores/portfolio.svelte'

import {
  isImportedPlanItem,
  loanRepaying,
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

  describe('fields that belong together are taken from one side', () => {
    const loan: ProfileLiability = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 10000,
      installment_frequency: 'monthly',
      annual_rate: 5,
      installment_amount: 500,
      remaining_term: 2,
      remaining_term_unit: 'years',
    }

    it("takes all of a loan's terms from the dialog when it changed one", () => {
      // Tab B changed the balance and re-derived the installment.
      const plan = makePlan({
        liabilities: [
          { ...loan, name: 'Mortgage', outstanding_balance: 8000, installment_amount: 400 },
        ],
      })
      // This dialog, opened earlier, changed the rate and re-derived the installment.
      const edited: ProfileLiability = { ...loan, annual_rate: 6, installment_amount: 510 }
      saveEditedPlanItem('liabilities', edited, loan, plan)
      // B's balance never ends up beside an installment worked out for another one;
      // B's rename, outside the loan terms, is kept.
      expect(plan.liabilities).toEqual([{ ...edited, name: 'Mortgage' }])
    })

    it("keeps a loan's terms changed elsewhere when the dialog left them all alone", () => {
      const changed = { ...loan, outstanding_balance: 8000, installment_amount: 400 }
      const plan = makePlan({ liabilities: [changed] })
      saveEditedPlanItem('liabilities', { ...loan, name: 'Mortgage' }, loan, plan)
      expect(plan.liabilities).toEqual([{ ...changed, name: 'Mortgage' }])
    })

    it("takes a financed asset's status, price and down payment with its loan", () => {
      const opened: ProfileTangibleAsset = {
        id: 't1',
        name: 'Flat',
        value: 100000,
        status: 'financed',
        down_payment: 20000,
        outstanding_balance: 80000,
        installment_frequency: 'monthly',
        annual_rate: 5,
        installment_amount: 800,
        remaining_term: 10,
        remaining_term_unit: 'years',
      }
      // Another tab raised the price, and with it the balance owed.
      const plan = makePlan({
        tangible_assets: [{ ...opened, value: 120000, outstanding_balance: 100000 }],
      })
      // This dialog raised the down payment, lowering the balance owed.
      const edited = { ...opened, down_payment: 30000, outstanding_balance: 70000 }
      saveEditedPlanItem('tangible_assets', edited, opened, plan)
      expect(plan.tangible_assets).toEqual([edited])
    })

    it('takes a timing with its year, month and age from the dialog', () => {
      const opened = inv('i1')
      // Another tab set a start at an age.
      const plan = makePlan({
        investments: [{ ...opened, start: 'when_age_is', start_age: 50 }],
      })
      // This dialog, opened earlier, set a start at a date.
      const edited: ProfileInvestment = {
        ...opened,
        start: 'at_specific_date',
        start_year: 2027,
        start_month: 3,
      }
      saveEditedPlanItem('investments', edited, opened, plan)
      expect(plan.investments).toEqual([edited])
    })

    it("takes only the timing the dialog changed, keeping another one's change", () => {
      const opened = inv('i1')
      const exit = { exit: 'at_specific_date' as const, exit_year: 2029, exit_month: 6 }
      const plan = makePlan({ investments: [{ ...opened, ...exit }] })
      const start = { start: 'at_specific_date' as const, start_year: 2027, start_month: 3 }
      saveEditedPlanItem('investments', { ...opened, ...start }, opened, plan)
      expect(plan.investments).toEqual([{ ...opened, ...start, ...exit }])
    })

    it.each(['entry_fee', 'exit_fee'] as const)('takes %s with its type', (fee) => {
      const opened: ProfileInvestment = { ...inv('i1'), [fee]: 500, [`${fee}_type`]: 'fixed' }
      const plan = makePlan({
        investments: [{ ...opened, [fee]: 5, [`${fee}_type`]: 'percentage' }],
      })
      const edited: ProfileInvestment = { ...opened, [fee]: 600 }
      saveEditedPlanItem('investments', edited, opened, plan)
      expect(plan.investments).toEqual([edited])
    })

    it("takes a loan start's year and month together", () => {
      const opened: ProfileLiability = {
        id: 'l1',
        name: 'Family loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
        taken_out_year: 2021,
        taken_out_month: 5,
      }
      const plan = makePlan({ liabilities: [{ ...opened, taken_out_month: 9 }] })
      const edited = { ...opened, taken_out_year: 2022 }
      saveEditedPlanItem('liabilities', edited, opened, plan)
      expect(plan.liabilities).toEqual([edited])
    })

    it("takes a one-time item's year and month together", () => {
      const opened: Expense = {
        id: 'e1',
        name: 'Car',
        amount: 100,
        schedule: 'one_time',
        transaction_year: 2027,
        transaction_month: 5,
      }
      const plan = makePlan({ expenses: [{ ...opened, transaction_month: 11 }] })
      const edited = { ...opened, transaction_year: 2028 }
      saveEditedPlanItem('expenses', edited, opened, plan)
      expect(plan.expenses).toEqual([edited])
    })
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

describe('removing a loan another loan repays', () => {
  // The mortgage of docs/product/projections.md example 36, refinanced in
  // January 2026 and again in January 2027.
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 100_000,
    status: 'financed',
    outstanding_balance: 50_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 500,
    remaining_term: 100,
    remaining_term_unit: 'months',
  }
  const second: ProfileLiability = {
    id: 'second',
    name: 'Second',
    outstanding_balance: 0,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 400,
    remaining_term: 0,
    start: 'at_specific_date',
    start_year: 2026,
    start_month: 1,
    repays_ids: ['house'],
    repays_keeps: 'installment',
  }
  const third: ProfileLiability = {
    ...second,
    id: 'third',
    name: 'Third',
    start_year: 2027,
    repays_ids: ['second'],
  }
  const profile: Profile = { name: 'Test', email: 'test@example.com' }
  const data = { ...emptyPlanData(), tangible_assets: [house] }
  const planned = () =>
    makePlan({ ...data, liabilities: [second, third], base: data, end_date: '2030-01-01' })

  it('finds the loan that names it', () => {
    expect(loanRepaying(planned(), 'house')).toEqual(second)
    expect(loanRepaying(planned(), 'third')).toBeUndefined()
  })

  it('removes them too, down the chain', () => {
    const plan = planned()
    removePlanItem('tangible_assets', 'house', plan, { then: 'remove', profile })
    expect(plan.tangible_assets).toEqual([])
    expect(plan.liabilities).toEqual([])
  })

  it('keeps them as ordinary loans of what they borrowed', () => {
    const plan = planned()
    removePlanItem('tangible_assets', 'house', plan, { then: 'keep', profile })
    // 43,500 was owed in January 2026: 108.75 months at 400.
    expect(plan.liabilities).toEqual([
      {
        id: 'second',
        name: 'Second',
        outstanding_balance: 43_500,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 400,
        remaining_term: 9.06,
        remaining_term_unit: 'years',
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 1,
      },
      third,
    ])
  })

  it('keeps what secures a loan whose repaid loan is removed', () => {
    const plan = planned()
    removePlanItem('liabilities', 'second', plan, { then: 'keep', profile })
    expect(plan.liabilities).toEqual([
      expect.objectContaining({ id: 'third', secured_by: ['house'] }),
    ])
  })

  it('keeps a loan that still repays another as it is', () => {
    const car: ProfileLiability = { ...second, id: 'car', name: 'Car', repays_ids: undefined }
    const both: ProfileLiability = {
      ...second,
      repays_ids: ['house', 'car'],
      secured_by: ['house'],
    }
    const plan = makePlan({ ...data, liabilities: [car, both], base: data })
    removePlanItem('tangible_assets', 'house', plan, { then: 'keep', profile })
    expect(plan.liabilities[1]).toEqual({ ...both, repays_ids: ['car'], secured_by: [] })
  })

  it('removes the middle of a chain and the loan after it', () => {
    const plan = planned()
    removePlanItem('liabilities', 'second', plan, { then: 'remove', profile })
    expect(plan.liabilities).toEqual([])
    expect(plan.tangible_assets).toEqual([house])
  })
})
