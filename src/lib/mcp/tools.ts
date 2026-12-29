import { z } from 'zod'

import { createPlan } from '$lib/plan-defaults'
import { removePlanItem, upsertPlanItem } from '$lib/plan-items'
import { projectPlan } from '$lib/plan-projection'
import {
  PLAN_LIST_KEYS,
  expenseSchema,
  incomeSchema,
  portfolioSchema,
  profileFieldsSchema,
  profileInvestmentSchema,
  profileLiabilitySchema,
  profileTangibleAssetSchema,
  transferSchema,
} from '$lib/schemas'
import { appStore } from '$lib/stores/app.svelte'

type App = typeof appStore

export type ToolResult = { content: { type: 'text'; text: string }[] }

/**
 * MCP tool annotations, a hint to clients (relay agents and WebMCP browser
 * agents alike) about what a tool does before they call it. A browser agent
 * acts on page content, so prompt-injection risk is higher here; a
 * `destructiveHint` at least lets a well-behaved agent ask first.
 */
export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean }

const READ_ONLY: ToolAnnotations = { readOnlyHint: true }
const WRITE: ToolAnnotations = { readOnlyHint: false }
const DESTRUCTIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true }

/**
 * A tool definition shared by both surfaces: the in-browser MCP server
 * (src/lib/mcp/mcp-server.ts, reached through the local relay) and WebMCP
 * (src/lib/mcp/web-mcp.ts, reached by agents running in the browser).
 * `execute` validates its input with `inputSchema` itself, so each surface
 * only has to forward raw arguments.
 */
export type KalkulTool = {
  name: string
  description: string
  inputSchema: z.ZodObject | undefined
  annotations: ToolAnnotations
  execute: (args: Record<string, unknown>) => ToolResult
}

function text(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] }
}

function findPortfolio(app: App, id: string) {
  const portfolio = app.portfolios.find((p) => p.id === id)
  if (!portfolio) throw new Error(`Unknown portfolio id: ${id}`)
  return portfolio
}

// The item schema for each plan list, to validate an upsert_plan_item payload
// against the list it is meant for (the input schema can only say "one of").
const LIST_ITEM_SCHEMAS = {
  investments: profileInvestmentSchema,
  tangible_assets: profileTangibleAssetSchema,
  liabilities: profileLiabilitySchema,
  incomes: incomeSchema,
  expenses: expenseSchema,
  transfers: transferSchema,
}

const planListInput = {
  portfolio_id: z.string(),
  list: z.enum(PLAN_LIST_KEYS),
}

function tool<S extends z.ZodObject>(
  name: string,
  description: string,
  inputSchema: S,
  annotations: ToolAnnotations,
  execute: (args: z.output<S>) => ToolResult,
): KalkulTool {
  return {
    name,
    description,
    inputSchema,
    annotations,
    execute: (args) => execute(inputSchema.parse(args)),
  }
}

export function kalkulTools(app: App = appStore): KalkulTool[] {
  return [
    {
      name: 'get_data',
      description:
        "The user's profile (financial data: what they have today) and portfolios (plans: scenarios, each holding its own copy of the financial data it was created from, edited since)",
      inputSchema: undefined,
      annotations: READ_ONLY,
      execute: () => text(JSON.parse(app.exportBackup())),
    },
    tool(
      'update_profile',
      "Merge the given fields into the profile, which is the user's financial data: what they have today. Array fields (investments, tangible_assets, liabilities, incomes, expenses, transfers) replace the whole list, so fetch, edit and write back the full array. Never use this while working on a plan: a plan holds its own copy of the data, so use upsert_plan_item and remove_plan_item, which change that plan only. Financial data has no planned timing: every item is already running (start immediately, end never, pay-off at term, no exit or sale date, no one-time items); when something starts, ends, is bought or sold belongs to a plan's copy of the item, via upsert_plan_item. Incomes and expenses are recurring and carry frequency, repeat_every (every N periods of the frequency, 1 when absent), start, end and change_over_time. A loan (a liability or a financed tangible asset) carries balance_date, the YYYY-MM-DD day its outstanding_balance and remaining_term are from: what is owed on a later day is worked out from there. When you change outstanding_balance, set balance_date to the day of the new balance, or leave it out for today, and state remaining_term as of that day. A liability or a financed tangible asset paid yearly may carry taken_out_year and taken_out_month, the month the loan was taken out: its installment falls in that month every year. Without them it falls on the anniversary of balance_date. A loan's repayment_type says how it is repaid: amortizing (the default), interest_only (each installment is the period's interest) or accruing (nothing is paid and the interest is added monthly, so installment_frequency must be monthly). An amortizing loan that is still owed needs an installment_amount or a remaining_term above 0. For the last two set installment_amount to 0, it is not read; the whole balance is paid at the end of remaining_term, and a remaining_term of 0 means no scheduled end. A liability's secured_by lists the ids of the tangible assets that secure it: while one of them is held its balance stays off the investable net worth and its installments are FI outflows, except that a loan repaid at the end (accruing) always comes off by its balance; a financed tangible asset's own loan is always secured by that asset. A snapshot never changes a loan. A financed tangible asset carries outstanding_balance only; down_payment and a pay-off of its loan belong to a plan's copy. In a snapshot, a missing cash_amount, an investment entry with no balance ({ id }) or a tangible asset entry with no value records an unknown figure, which History calculates; an investment or asset with no entry was not held, and no cash is cash_amount: 0.",
      profileFieldsSchema.partial(),
      WRITE,
      (args) => {
        app.updateProfile(args)
        return text(app.profile.toJSON())
      },
    ),
    tool(
      'add_portfolio',
      "Create a portfolio (plan): a scenario built on a copy of the profile's cash and items taken now, which the plan keeps as its base. Change the copy with upsert_plan_item and remove_plan_item. Returns its id",
      portfolioSchema.pick({
        name: true,
        notes: true,
        start_date: true,
        end_date: true,
        inflation_rate: true,
      }),
      WRITE,
      (args) => text({ id: app.addPortfolio(createPlan(app.profile, args)) }),
    ),
    tool(
      'update_portfolio',
      "Merge the given fields into the portfolio with this id: name, notes, dates, inflation_rate and cash_amount (the cash the plan opens with). For the plan's items prefer upsert_plan_item and remove_plan_item. The base is what the plan was created from and is never edited.",
      portfolioSchema.omit({ base: true }).partial().required({ id: true }),
      WRITE,
      ({ id, ...updates }) => {
        const portfolio = findPortfolio(app, id)
        portfolio.update(updates)
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'delete_portfolio',
      'Delete the portfolio with this id',
      z.object({ id: z.string() }),
      DESTRUCTIVE,
      ({ id }) => {
        findPortfolio(app, id).delete()
        return text({ ok: true })
      },
    ),
    tool(
      'upsert_plan_item',
      "Add or change an item in a plan: replaced by id when the plan has it, else added. The change lands on the plan only. A start or purchase of now is the current month as at_specific_date. Use this, never update_profile, for whatever is changed while working on a plan. A financed tangible asset carries outstanding_balance (the loan, which the projection uses). One added in the plan also carries down_payment (the cash paid at purchase, shown in the plan dialog): keep outstanding_balance at value less down_payment and change the two together, or leave down_payment out and the dialog derives it from the balance. One the plan was created with has no down_payment: change its outstanding_balance alone. An investment or tangible asset added in the plan with a start or purchase of immediately, or none, is bought with cash in the plan's first month. A loan runs from its start month and is settled in its pay-off month. A start on debt the user already carries is ignored, and so is a purchase on a tangible asset or a start on an investment the plan was created with: it is already owned. A yearly installment falls on the anniversary of the loan: twelve months after its start month for a liability added in the plan, twelve months after the purchase for the loan of an asset added in the plan, counted from the start of the plan when that is later. The loan of an item the plan was created with counts from taken_out_year and taken_out_month, and without them pays in every twelfth month from the start of the plan. A financed tangible asset may carry a pay_off of at_specific_date with pay_off_year and pay_off_month, as a liability does: the loan is paid off from cash in that month and the asset is kept. A loan's repayment_type says how it is repaid: amortizing (the default), interest_only (each installment is the period's interest) or accruing (nothing is paid and the interest is added monthly, so installment_frequency must be monthly). An amortizing loan that is still owed needs an installment_amount or a remaining_term above 0. For the last two set installment_amount to 0, it is not read; the whole balance is paid at the end of remaining_term, and a remaining_term of 0 means no scheduled end. A liability's secured_by lists the ids of the tangible assets that secure it: while one of them is held its balance stays off the investable net worth and its installments are FI outflows, except that a loan repaid at the end (accruing) always comes off by its balance; a financed tangible asset's own loan is always secured by that asset. The sale of the last of them settles the liability. A loan has no dated changes: to refinance it, or to change its rate or installment from some month, add a liability that starts in that month and names it in repays_ids (ids of liabilities, or of financed tangible assets for their loans; several for a consolidation). Each loan named is paid off in that month, after its installment, and needs no pay_off of its own. The new liability borrows what they owe then together: its outstanding_balance is not read, and repays_keeps says whether its term (the default) or its installment stays as given while the other follows. With repays_principal of specific_amount it borrows outstanding_balance instead: less leaves cash to pay the rest (an extra repayment), more stays in cash; it pays them in the order given. It is secured by everything that secured the loans it repays unless it has a secured_by of its own, which may be empty. A liability that finds nothing owed is never taken out. Only a liability added in the plan may repay others, and a loan is repaid by one liability at most: a second one that names it is rejected. A longer term alone is an edit of remaining_term. Returns the portfolio.",
      z.object({
        ...planListInput,
        // Not a union of the item schemas: z.union takes the first that parses
        // and z.object strips unknown keys, so a transfer would come out as an
        // income without its endpoints. The list's own schema validates below.
        item: z.looseObject({ id: z.string() }),
      }),
      WRITE,
      ({ portfolio_id, list, item }) => {
        const portfolio = findPortfolio(app, portfolio_id)
        const parsed = LIST_ITEM_SCHEMAS[list].parse(item)
        upsertPlanItem(list, parsed, portfolio)
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'remove_plan_item',
      "Remove an item from a plan. Financial data is never changed. When the item is a liability or a financed tangible asset that another liability repays (repays_ids), repaying_loans says what becomes of that one: 'keep' (the default) leaves it repaying the other loans it names, or with none left as an ordinary loan of what it borrowed; 'remove' removes it too, and the loan that repays it in turn. Returns the portfolio.",
      z.object({
        ...planListInput,
        id: z.string(),
        repaying_loans: z.enum(['keep', 'remove']).optional(),
      }),
      DESTRUCTIVE,
      ({ portfolio_id, list, id, repaying_loans }) => {
        const portfolio = findPortfolio(app, portfolio_id)
        removePlanItem(list, id, portfolio, {
          then: repaying_loans ?? 'keep',
          profile: app.profile.toJSON(),
        })
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'get_projection',
      "Yearly projection of a portfolio computed by the app, simulated month by month (balances at the end of each December, flows summed over the year): `years` holds net worth, cash, investments, tangible assets and liabilities with a per-item breakdown, each investment's cost basis (`costBasisByItem`: what was paid in and is still in it, which a transfer's tax is counted from), the year's cash flow (income, expenses, property tax, installments and transfers per item), the loans paid off in one go (`loansPaidOffByItem`: a pay-off, a sale of the asset or a balance falling due, paid from cash and not in `cashFlow` or `totalInstallments`), investable net worth, FI % and runway. FI % and the runway are the dashboard's figures on each year's closing balances; `runwayYears` is null when the money never runs out and absent when there is nothing to pay. The projection stops at the first thing the plan cannot pay for: `error` then names the month, the balance that ran short (`sourceId`, 'cash' or an investment) and the item it could not cover, and `years` ends with the year before it",
      z.object({ portfolio_id: z.string() }),
      READ_ONLY,
      ({ portfolio_id }) =>
        text(projectPlan(findPortfolio(app, portfolio_id).toJSON(), app.profile.toJSON())),
    ),
  ]
}
